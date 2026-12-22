import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Check, Copy, Download, Eye, FileText, Pencil, Plus, Send, Trash2, Truck, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, download, viewPdf } from '../lib/api';
import { useSession } from '../lib/auth';
import { fmtDate, money, num } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { ActivityPanel } from '../components/activity';
import { FieldGrid, RecordForm, idOptions, toOptions, useForm, type FieldDef, type Values } from '../components/form';
import { ResourceList } from '../components/list';
import { Modal, useConfirm } from '../components/overlay';
import { History } from '../components/record';
import { Button, Card, DefList, Empty, ErrorNote, Loading, PageHeader, Person, Status } from '../components/ui';

interface QuoteItem {
  product_id: string;
  description: string;
  hsn_code: string;
  unit: string;
  qty: string;
  rate: string;
  discount_percent: string;
  gst_rate: string;
}

const blankItem = (p?: Row): QuoteItem => ({
  product_id: p ? String(p.id) : '',
  description: p?.name ?? '',
  hsn_code: p?.hsn_code ?? '',
  unit: p?.unit ?? '',
  qty: '1',
  rate: p?.price !== undefined ? String(p.price) : '',
  discount_percent: '',
  gst_rate: p?.gst_rate !== undefined ? String(p.gst_rate) : '18',
});

const round2 = (n: number) => Math.round(n * 100) / 100;

function useQuoteLookups(accountId?: string) {
  return {
    accounts: useLookup('accounts').data,
    contacts: useLookup('contacts', accountId || null, Boolean(accountId)).data,
    opportunities: useLookup('opportunities', accountId || null, Boolean(accountId)).data,
    employees: useLookup('employees').data,
    products: useLookup('products').data,
  };
}

function headerFields(meta: Meta, lk: ReturnType<typeof useQuoteLookups>): FieldDef[] {
  return [
    { name: 'account_id', label: 'Customer', type: 'select', required: true, options: idOptions(lk.accounts as any, (a: any) => a.name), derive: () => ({ contact_id: '', opportunity_id: '' }) },
    { name: 'contact_id', label: 'Contact person', type: 'select', options: idOptions(lk.contacts as any, (c: any) => `${c.name}${c.designation ? ` — ${c.designation}` : ''}`), placeholder: 'Optional' },
    { name: 'opportunity_id', label: 'Linked deal', type: 'select', options: idOptions(lk.opportunities as any, (o: any) => `${o.opp_no} — ${o.title}`), placeholder: 'None', full: true },
    { name: 'subject', label: 'Subject', full: true, placeholder: 'Supply and commissioning of equipment — Pune Division' },
    { name: 'quote_date', label: 'Quote date', type: 'date' },
    { name: 'valid_till', label: 'Valid till', type: 'date', hint: 'Defaults to 30 days from quote date' },
    { name: 'place_of_supply', label: 'Place of supply (for GST)', placeholder: 'Maharashtra' },
    { name: 'is_export', label: 'Export supply (zero-rated, under LUT)', type: 'checkbox' },
    { name: 'currency', label: 'Currency', type: 'select', required: true, options: toOptions(meta.currencies) },
    { name: 'exchange_rate', label: 'Exchange rate to ₹', type: 'number', min: 0.0001, required: true, showIf: (v) => Boolean(v.currency && v.currency !== 'INR') },
    { name: 'freight', label: 'Freight (₹, taxed with goods)', type: 'number', min: 0 },
    { name: 'owner_id', label: 'Owner', type: 'select', options: idOptions(lk.employees as any, (e: any) => e.name), placeholder: 'Me' },
    { name: 'payment_terms', label: 'Payment terms', type: 'textarea', full: true, placeholder: '100% against LC / advance…' },
    { name: 'delivery_terms', label: 'Delivery terms', type: 'textarea', full: true },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];
}

function QuoteForm({ initial, items: initialItems, submitLabel, onSubmit, onCancel }: { initial: Values; items: QuoteItem[]; submitLabel: string; onSubmit: (values: Values, items: QuoteItem[]) => Promise<void>; onCancel?: () => void }) {
  const meta = useMeta().data!;
  const [items, setItems] = useState<QuoteItem[]>(initialItems.length ? initialItems : [blankItem()]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [accountId, setAccountId] = useState(initial.account_id ? String(initial.account_id) : '');
  const lk = useQuoteLookups(accountId || undefined);
  const form = useForm(headerFields(meta, lk), initial);
  useEffect(() => {
    if (form.values.account_id && String(form.values.account_id) !== accountId) setAccountId(String(form.values.account_id));
  }, [form.values.account_id, accountId]);
  const values = form.values;
  const account = lk.accounts?.find((a) => a.id === Number(values.account_id));
  const currency = values.currency || 'INR';
  const isExport = Boolean(values.is_export) || (account ? (account.country ?? 'India') !== 'India' : false);

  const totals = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    let principalRate = 18;
    let principalAmount = -1;
    for (const item of items) {
      const gross = (Number(item.qty) || 0) * (Number(item.rate) || 0);
      const amount = round2(gross - (gross * (Number(item.discount_percent) || 0)) / 100);
      const rate = isExport ? 0 : Number(item.gst_rate || 18);
      if (amount > principalAmount) { principalAmount = amount; principalRate = rate; }
      taxable += amount;
      tax += (amount * rate) / 100;
    }
    const freight = Number(values.freight ?? 0) || 0;
    tax += (freight * principalRate) / 100;
    const intra = !isExport && !values.place_of_supply || (!isExport && (values.place_of_supply || account?.state || meta.company.state).toLowerCase() === meta.company.state.toLowerCase());
    const cgst = intra ? round2(tax / 2) : 0;
    const igst = intra || isExport ? 0 : round2(tax);
    const exact = taxable + freight + cgst + (intra ? tax - cgst : igst);
    return { taxable: round2(taxable), freight, cgst, sgst: intra ? round2(tax - cgst) : 0, igst, total: isExport ? exact : Math.round(exact), maxDiscount: Math.max(0, ...items.map((i) => Number(i.discount_percent) || 0)), intra };
  }, [items, values.freight, values.place_of_supply, isExport, account?.state, meta.company.state]);

  const patchItem = (index: number, patch: Partial<QuoteItem>) => setItems((list) => list.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const clean = items.filter((i) => i.description.trim() || i.product_id);
    if (!clean.length) { setError('Add at least one item.'); return; }
    if (clean.some((i) => !i.description.trim() || !(Number(i.qty) > 0) || i.rate === '' || Number(i.rate) < 0)) { setError('Every item needs a description, quantity and rate.'); return; }
    setBusy(true);
    try {
      await onSubmit(form.values, clean);
    } catch (err) {
      const apiError = err as { message?: string; details?: Record<string, string> };
      if (apiError.details) form.setErrors(apiError.details);
      setError(apiError.message ?? 'Could not save the quotation.');
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <FieldGrid fields={headerFields(meta, lk)} form={form} />
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-display font-semibold text-brand-950">Items</h3>
          <Button size="sm" icon={Plus} onClick={() => setItems((list) => [...list, blankItem()])}>Add item</Button>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2 font-semibold">Product</th>
                <th className="px-3 py-2 font-semibold">Description *</th>
                <th className="w-24 px-3 py-2 font-semibold">HSN</th>
                <th className="w-20 px-3 py-2 font-semibold">Unit</th>
                <th className="w-20 px-3 py-2 font-semibold">Qty *</th>
                <th className="w-28 px-3 py-2 font-semibold">Rate *</th>
                <th className="w-24 px-3 py-2 font-semibold">Disc %</th>
                <th className="w-24 px-3 py-2 font-semibold">GST %</th>
                <th className="w-28 px-3 py-2 text-right font-semibold">Amount</th>
                <th className="w-10 px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60">
              {items.map((item, i) => {
                const gross = (Number(item.qty) || 0) * (Number(item.rate) || 0);
                const amount = round2(gross - (gross * (Number(item.discount_percent) || 0)) / 100);
                return (
                  <tr key={i} className="align-top">
                    <td className="px-2 py-2">
                      <select className="input" value={item.product_id} onChange={(e) => { const p = lk.products?.find((x) => x.id === Number(e.target.value)); patchItem(i, p ? blankItem(p) : { product_id: '' }); }}>
                        <option value="">Custom item…</option>
                        {lk.products?.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-2"><input className="input" value={item.description} required onChange={(e) => patchItem(i, { description: e.target.value })} /></td>
                    <td className="px-2 py-2"><input className="input" value={item.hsn_code} onChange={(e) => patchItem(i, { hsn_code: e.target.value })} /></td>
                    <td className="px-2 py-2"><input className="input" value={item.unit} onChange={(e) => patchItem(i, { unit: e.target.value })} /></td>
                    <td className="px-2 py-2"><input className="input" type="number" min="0.001" step="any" value={item.qty} required onChange={(e) => patchItem(i, { qty: e.target.value })} /></td>
                    <td className="px-2 py-2"><input className="input" type="number" min="0" step="any" value={item.rate} required onChange={(e) => patchItem(i, { rate: e.target.value })} /></td>
                    <td className="px-2 py-2"><input className="input" type="number" min="0" max="100" step="any" value={item.discount_percent} onChange={(e) => patchItem(i, { discount_percent: e.target.value })} /></td>
                    <td className="px-2 py-2"><input className="input" type="number" min="0" max="100" step="any" disabled={isExport} value={isExport ? '0' : item.gst_rate} onChange={(e) => patchItem(i, { gst_rate: e.target.value })} /></td>
                    <td className="px-2 py-2 text-right font-medium whitespace-nowrap">{money(amount, currency)}</td>
                    <td className="px-2 py-2"><button type="button" aria-label="Remove item" disabled={items.length === 1} className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-accent-600 disabled:opacity-30" onClick={() => setItems((list) => list.filter((_, x) => x !== i))}><Trash2 className="size-4" /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 ml-auto w-full max-w-xs space-y-1 text-sm">
          <Row label="Taxable" value={money(totals.taxable, currency)} />
          <Row label="Freight" value={money(totals.freight, currency)} />
          {totals.intra ? (<><Row label="CGST" value={money(totals.cgst, currency)} /><Row label="SGST" value={money(totals.sgst, currency)} /></>) : totals.igst > 0 && <Row label="IGST" value={money(totals.igst, currency)} />}
          <div className="flex justify-between border-t border-slate-200 pt-1.5 font-display text-base font-semibold text-brand-950"><span>Total</span><span>{money(totals.total, currency)}</span></div>
          <p className="text-xs text-slate-500">Indicative — server computes GST by place of supply. Discount above {meta.policy.maxDiscountPercent}% needs manager approval.</p>
        </div>
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" loading={busy}>{submitLabel}</Button>
      </div>
    </form>
  );
}

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex justify-between text-slate-600"><span>{label}</span><span className="font-medium text-slate-800">{value}</span></div>
);

const toPayload = (values: Values, items: QuoteItem[]) => ({
  ...values,
  items: items.map((i) => ({
    product_id: i.product_id ? Number(i.product_id) : undefined,
    description: i.description,
    hsn_code: i.hsn_code || undefined,
    unit: i.unit || undefined,
    qty: Number(i.qty),
    rate: Number(i.rate),
    discount_percent: i.discount_percent === '' ? undefined : Number(i.discount_percent),
    gst_rate: i.gst_rate === '' ? undefined : Number(i.gst_rate),
  })),
});

export function Quotations() {
  const { can } = useSession();
  const navigate = useNavigate();
  const employees = useLookup('employees').data;
  return (
    <>
      <PageHeader
        title="Quotations"
        subtitle="GST quotations with discount approvals, revisions and one-click PDF for the customer."
        actions={can('quotations', 'c') && <Button variant="primary" icon={Plus} onClick={() => navigate('/quotations/new')}>New quotation</Button>}
      />
      <ResourceList
        path="/quotations"
        tabs={[
          { id: 'draft', label: 'Draft', params: { status: 'draft' } },
          { id: 'sent', label: 'Sent', params: { status: 'sent' } },
          { id: 'accepted', label: 'Accepted', params: { status: 'accepted' } },
          { id: 'rejected', label: 'Rejected', params: { status: 'rejected' } },
          { id: 'all', label: 'All' },
        ]}
        filters={[
          { name: 'status', label: 'Status', options: toOptions(['draft', 'sent', 'accepted', 'rejected', 'revised']) },
          { name: 'approval_status', label: 'Approval', options: toOptions(['not_required', 'pending', 'approved', 'rejected']) },
          { name: 'owner_id', label: 'Owner', options: idOptions(employees, (e) => e.name) },
        ]}
                exportName="quotations"
        searchPlaceholder="Quote no, subject, customer…"
        onRowClick={(r) => navigate(`/quotations/${r.id}`)}
        columns={[
          { header: 'Quotation', sort: 'number', cell: (r) => (<div className="max-w-72"><p className="truncate font-medium text-slate-900">{r.quote_no}</p><p className="truncate text-xs text-slate-500">{r.subject || r.account_name}</p></div>) },
          { header: 'Customer', sort: 'account', hide: 'md', cell: (r) => r.account_name },
          { header: 'Date', sort: 'date', hide: 'lg', cell: (r) => fmtDate(r.quote_date) },
          { header: 'Valid till', hide: 'xl', cell: (r) => fmtDate(r.valid_till) },
          { header: 'Total', sort: 'total', cell: (r) => <span className="whitespace-nowrap font-medium">{money(r.total, r.currency)}</span> },
          { header: 'Approval', hide: 'md', cell: (r) => <Status value={r.approval_status} label={r.approval_status === 'not_required' ? 'Not required' : undefined} /> },
          { header: 'Status', cell: (r) => <Status value={r.status} /> },
          { header: 'Owner', hide: 'xl', cell: (r) => <Person name={r.owner_name} /> },
        ]}
      />
    </>
  );
}

export function QuotationEditor() {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const meta = useMeta().data;
  const create = useAction((body: Row) => api<Row>('/quotations', { method: 'POST', body }), { success: 'Quotation created', silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader title="New quotation" subtitle="Server applies GST, discount approval rules and quote numbering on save." actions={<Button icon={ArrowLeft} onClick={() => navigate('/quotations')}>Back to quotations</Button>} />
      <div className="card min-h-0 flex-1 overflow-y-auto p-5">
        <QuoteForm
          initial={{ account_id: search.get('account_id') ?? '', opportunity_id: search.get('opportunity_id') ?? '', quote_date: meta.today, currency: 'INR', gst_rate_note: '' }}
          items={[]}
          submitLabel="Create quotation"
          onSubmit={async (values, items) => { const quote = await create.mutateAsync(toPayload(values, items)); navigate(`/quotations/${quote.id}`); }}
          onCancel={() => navigate('/quotations')}
        />
      </div>
    </>
  );
}

export function QuotationDetail() {
  const { id } = useParams();
  const quoteId = Number(id);
  const { can } = useSession();
  const meta = useMeta().data;
  const navigate = useNavigate();
  const { data: quote, isLoading, isError, error } = useGet<Row>(quoteId ? `/quotations/${quoteId}` : null);
  const [editing, setEditing] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const act = useAction((variables: { path: string; body?: Row }) => api(variables.path, { method: 'POST', body: variables.body }), { silent: true });
  const update = useAction((body: Row) => api<Row>(`/quotations/${quoteId}`, { method: 'PUT', body }), { success: 'Quotation updated', onSuccess: () => setEditing(false), silent: true });
  const convert = useAction((body: Row) => api<Row>(`/quotations/${quoteId}/convert`, { method: 'POST', body }), { success: 'Order created from quotation', onSuccess: (order) => navigate(`/orders/${order.id}`), silent: true });

  if (isError) return <ErrorNote error={error} />;
  if (isLoading || !quote || !meta) return <Loading />;
  const items: Row[] = quote.items ?? [];
  const maxDiscount = Math.max(0, ...items.map((i) => Number(i.discount_percent) || 0));
  const ask = (title: string, message: string, label: string, run: () => void) => confirm({ title, message, confirmLabel: label, onConfirm: run });
  const post = (path: string, body?: Row, success?: string) => act.mutateAsync({ path, body }).then(() => success && toast.success(success)).catch((e) => toast.error(e.message));

  return (
    <>
      <PageHeader
        title={quote.quote_no}
        subtitle={`${quote.account_name}${quote.subject ? ` · ${quote.subject}` : ''}`}
        actions={
          <>
            <Button icon={ArrowLeft} onClick={() => navigate('/quotations')}>All quotations</Button>
            <Button icon={Eye} onClick={() => viewPdf(`/quotations/${quote.id}/pdf`).catch((e) => toast.error(e.message))}>View</Button>
            <Button icon={Download} onClick={() => download(`/quotations/${quote.id}/pdf`, `${quote.quote_no}.pdf`).catch((e) => toast.error(e.message))}>PDF</Button>
            {can('quotations', 'u') && quote.status === 'draft' && !editing && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}
          </>
        }
      />

      {quote.approval_status === 'pending' && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="flex-1">Discount approval pending{maxDiscount ? ` (max ${maxDiscount}% on a line)` : ''}. Above {meta.policy.maxDiscountPercent}% needs a manager.</span>
          {can('quotations', 'a') && (
            <>
              <Button size="sm" variant="success" icon={Check} onClick={() => ask('Approve discount?', 'This quotation can now be sent to the customer.', 'Approve', () => void post(`/quotations/${quote.id}/approval`, { approve: true }, 'Approved'))}>Approve</Button>
              <Button size="sm" variant="danger" icon={X} onClick={() => ask('Reject discount?', 'The quotation stays blocked until the discount is reduced.', 'Reject', () => void post(`/quotations/${quote.id}/approval`, { approve: false }, 'Rejected'))}>Reject</Button>
            </>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Status value={quote.status} />
        <Status value={quote.approval_status} label={quote.approval_status === 'not_required' ? 'No approval needed' : undefined} />
        {quote.order_id && <Link to={`/orders/${quote.order_id}`} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20"><Truck className="size-3.5" /> Order created</Link>}
        {quote.revision > 0 && <span className="text-xs text-slate-500">Revision {quote.revision}</span>}
      </div>

      {editing ? (
        <div className="card min-h-0 flex-1 overflow-y-auto p-5">
          <QuoteForm
            initial={quote}
            items={items.map((i) => ({ product_id: i.product_id ? String(i.product_id) : '', description: i.description ?? '', hsn_code: i.hsn_code ?? '', unit: i.unit ?? '', qty: String(i.qty ?? ''), rate: String(i.rate ?? ''), discount_percent: i.discount_percent ? String(i.discount_percent) : '', gst_rate: i.gst_rate !== undefined && i.gst_rate !== null ? String(i.gst_rate) : '' }))}
            submitLabel="Save quotation"
            onSubmit={async (values, its) => { await update.mutateAsync(toPayload(values, its)); }}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto pr-1 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <Card title="Items" flush>
              {items.length === 0 ? <Empty icon={FileText} title="No items" /> : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase"><tr><th className="th">Item</th><th className="th">Qty</th><th className="th">Rate</th><th className="th">Disc</th><th className="th">GST</th><th className="th text-right">Amount</th></tr></thead>
                    <tbody className="divide-y divide-slate-200/60">
                      {items.map((i) => (
                        <tr key={i.id}>
                          <td className="td"><span className="block font-medium text-slate-900">{i.description}</span><span className="text-xs text-slate-500">{[i.hsn_code && `HSN ${i.hsn_code}`, i.unit].filter(Boolean).join(' · ')}</span></td>
                          <td className="td">{num(i.qty)}{i.unit ? ` ${i.unit}` : ''}</td>
                          <td className="td">{money(i.rate, quote.currency)}</td>
                          <td className="td">{i.discount_percent ? `${i.discount_percent}%` : '—'}</td>
                          <td className="td">{i.gst_rate}%</td>
                          <td className="td text-right font-medium">{money(i.amount, quote.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card title="Follow-ups & notes"><ActivityPanel type="quotation" id={quote.id} /></Card>
            <History entity="quotation" id={quote.id} />
          </div>

          <div className="space-y-4">
            <Card title="Totals" actions={<Status value={quote.status} />}>
              <div className="space-y-1.5 text-sm">
                <Row label="Subtotal" value={money(quote.subtotal, quote.currency)} />
                <Row label="Discount" value={`− ${money(quote.discount_total, quote.currency)}`} />
                <Row label="Taxable" value={money(quote.taxable, quote.currency)} />
                <Row label="Freight" value={money(quote.freight, quote.currency)} />
                {Number(quote.cgst) > 0 && (<><Row label="CGST" value={money(quote.cgst, quote.currency)} /><Row label="SGST" value={money(quote.sgst, quote.currency)} /></>)}
                {Number(quote.igst) > 0 && <Row label="IGST" value={money(quote.igst, quote.currency)} />}
                <div className="flex justify-between border-t border-slate-200 pt-2 font-display text-lg font-semibold text-brand-950"><span>Total</span><span>{money(quote.total, quote.currency)}</span></div>
                {quote.currency !== 'INR' && <p className="text-xs text-slate-500">≈ {money(quote.total * (quote.exchange_rate || 1), 'INR')} at {quote.exchange_rate}</p>}
              </div>
            </Card>
            <Card title="Details">
              <DefList
                columns={1}
                items={[
                  ['Customer', <Link key="a" className="text-brand-600 hover:underline" to={`/accounts/${quote.account_id}`}>{quote.account_name}</Link>],
                  ['Contact', quote.contact?.name],
                  ['Deal', quote.opportunity_id && <Link key="o" className="text-brand-600 hover:underline" to={`/pipeline?open=${quote.opportunity_id}`}>{quote.opportunity_title}</Link>],
                  ['Quote date', fmtDate(quote.quote_date)],
                  ['Valid till', fmtDate(quote.valid_till)],
                  ['Place of supply', quote.place_of_supply],
                  ['Owner', <Person key="own" name={quote.owner_name} />],
                  ['Payment terms', quote.payment_terms],
                  ['Delivery terms', quote.delivery_terms],
                  ['Notes', quote.notes],
                ]}
              />
            </Card>
            <Card title="Actions">
              <div className="flex flex-wrap gap-2">
                {can('quotations', 'u') && quote.status === 'draft' && quote.approval_status !== 'pending' && quote.approval_status !== 'rejected' && (
                  <>
                    <Button variant="primary" icon={Send} onClick={() => ask('Send quotation?', 'Mark this quotation as sent to the customer.', 'Mark sent', () => void post(`/quotations/${quote.id}/status`, { status: 'sent' }, 'Marked as sent'))}>Mark sent</Button>
                    <Button variant="danger" icon={X} onClick={() => ask('Reject quotation?', 'This quotation will be marked rejected.', 'Reject', () => void post(`/quotations/${quote.id}/status`, { status: 'rejected' }, 'Rejected'))}>Reject</Button>
                  </>
                )}
                {can('quotations', 'u') && quote.status === 'sent' && (
                  <>
                    <Button variant="success" icon={Check} onClick={() => ask('Accept quotation?', 'The customer has accepted this quotation.', 'Accept', () => void post(`/quotations/${quote.id}/status`, { status: 'accepted' }, 'Accepted'))}>Mark accepted</Button>
                    <Button variant="danger" icon={X} onClick={() => ask('Reject quotation?', 'This quotation will be marked rejected.', 'Reject', () => void post(`/quotations/${quote.id}/status`, { status: 'rejected' }, 'Rejected'))}>Reject</Button>
                  </>
                )}
                {can('quotations', 'c') && !['accepted', 'revised'].includes(quote.status) && (
                  <Button icon={Copy} onClick={() => ask('Create revision?', 'A new draft copy will be created and this one marked revised.', 'Revise', () => act.mutateAsync({ path: `/quotations/${quote.id}/revise` }).then((r: any) => navigate(`/quotations/${r.id}`)).catch((e) => toast.error(e.message)))}>Revise</Button>
                )}
                {can('orders', 'c') && ['sent', 'accepted'].includes(quote.status) && !quote.order_id && (
                  <Button variant="accent" icon={Truck} onClick={() => setConvertOpen(true)}>Convert to order</Button>
                )}
              </div>
              {quote.approval_status === 'rejected' && <p className="mt-3 text-sm text-red-700">Discount approval was rejected. Edit the discount and save again.</p>}
            </Card>
          </div>
        </div>
      )}

      <Modal open={convertOpen} onClose={() => setConvertOpen(false)} title="Convert to order" subtitle={`${quote.quote_no} · ${quote.account_name}`}>
        <RecordForm
          fields={[
            { name: 'po_number', label: 'Customer PO number' },
            { name: 'po_date', label: 'PO date', type: 'date' },
            { name: 'delivery_due', label: 'Delivery due', type: 'date' },
            { name: 'inspection_agency', label: 'Inspection agency', type: 'select', options: toOptions(meta.inspectionAgencies), required: true },
          ]}
          initial={{ inspection_agency: 'none' }}
          onSubmit={(v) => convert.mutateAsync(v)}
          onCancel={() => setConvertOpen(false)}
          submitLabel="Create order"
        />
      </Modal>
      {confirmDialog}
    </>
  );
}
