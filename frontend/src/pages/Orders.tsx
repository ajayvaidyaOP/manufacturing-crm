import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, BadgeCheck, Banknote, Download, Eye, Pencil, ShieldAlert, Trash2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { api, download, viewPdf } from '../lib/api';
import { useSession } from '../lib/auth';
import { fmtDate, money, num, relDays, daysFrom } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { ActivityPanel } from '../components/activity';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../components/form';
import { ResourceList } from '../components/list';
import { Modal, useConfirm } from '../components/overlay';
import { Button, Card, DefList, Empty, ErrorNote, Loading, PageHeader, Person, Progress, Stat, Status, Stepper } from '../components/ui';
import { HandCoins, IndianRupee } from 'lucide-react';

export const ORDER_FLOW = ['confirmed', 'in_production', 'inspection', 'ready', 'dispatched', 'delivered', 'closed'];
const FLOW_LABEL: Record<string, string> = { confirmed: 'Confirmed', in_production: 'Production', inspection: 'Inspection', ready: 'Ready', dispatched: 'Dispatched', delivered: 'Delivered', closed: 'Closed' };

function orderFields(meta: Meta): FieldDef[] {
  return [
    { name: 'status', label: 'Status', type: 'select', options: toOptions(meta.orderStatuses, (s) => FLOW_LABEL[s] ?? s.replaceAll('_', ' ')) },
    { name: 'inspection_agency', label: 'Inspection agency', type: 'select', options: toOptions(meta.inspectionAgencies) },
    { name: 'inspection_status', label: 'Inspection status', type: 'select', options: [{ value: 'pending', label: 'Pending' }, { value: 'passed', label: 'Passed' }, { value: 'rejected', label: 'Rejected' }, { value: 'not_required', label: 'Not required' }] },
    { name: 'inspection_cert_no', label: 'Inspection certificate no.' },
    { name: 'po_number', label: 'PO number' },
    { name: 'po_date', label: 'PO date', type: 'date' },
    { name: 'delivery_due', label: 'Delivery due', type: 'date' },
    { name: 'transporter', label: 'Transporter' },
    { name: 'lr_no', label: 'LR / GR no.' },
    { name: 'eway_bill_no', label: 'E-way bill no.' },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];
}

export function Orders() {
  const meta = useMeta().data;
  const navigate = useNavigate();
  const employees = useLookup('employees').data;
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader title="Orders & Payments" subtitle="Confirmed orders move through production, inspection and dispatch — payments tracked on the same record." />
      <ResourceList
        path="/orders"
        tabs={[
          { id: 'open', label: 'Open', params: { open: 1 } },
          { id: 'due', label: 'Payments due', params: { due: 1 } },
          { id: 'production', label: 'In production', params: { status: 'in_production' } },
          { id: 'inspection', label: 'Inspection', params: { status: 'inspection' } },
          { id: 'dispatched', label: 'Dispatched', params: { status: 'dispatched' } },
          { id: 'delivered', label: 'Delivered', params: { status: 'delivered' } },
          { id: 'closed', label: 'Closed', params: { status: 'closed' } },
          { id: 'all', label: 'All' },
        ]}
        filters={[
          { name: 'status', label: 'Status', options: toOptions(meta.orderStatuses) },
          { name: 'inspection_agency', label: 'Inspection', options: toOptions(meta.inspectionAgencies) },
          { name: 'owner_id', label: 'Owner', options: idOptions(employees, (e) => e.name) },
        ]}
        exportName="orders"
        searchPlaceholder="Order no, PO no, customer, LR no…"
        onRowClick={(r) => navigate(`/orders/${r.id}`)}
        columns={[
          {
            header: 'Order',
            sort: 'date',
            cell: (r) => (<div className="max-w-64"><p className="truncate font-medium text-slate-900">{r.order_no}</p><p className="truncate text-xs text-slate-500">{r.account_name}</p></div>),
          },
          { header: 'PO', hide: 'lg', cell: (r) => r.po_number ? (<span>{r.po_number}<span className="block text-xs text-slate-500">{fmtDate(r.po_date)}</span></span>) : '—' },
          { header: 'Delivery due', sort: 'delivery', hide: 'md', cell: (r) => r.delivery_due ? <DueMeta due={r.delivery_due} today={meta.today} done={['delivered', 'closed', 'cancelled'].includes(r.status)} /> : '—' },
          { header: 'Status', cell: (r) => <Status value={r.status} label={FLOW_LABEL[r.status] ?? r.status} /> },
          {
            header: 'Value / received',
            sort: 'total',
            cell: (r) => {
              const pct = Number(r.total) > 0 ? (Number(r.amount_received) / Number(r.total)) * 100 : 0;
              return (
                <span className="block min-w-36">
                  <span className="block whitespace-nowrap font-medium">{money(r.total, r.currency)}</span>
                  <Progress value={pct} tone={r.balance <= 0.5 ? 'green' : 'amber'} className="mt-1 h-1.5" />
                  <span className="mt-0.5 block text-xs text-slate-500">{r.balance > 0.5 ? `${money(r.balance, r.currency)} due` : 'Fully paid'}</span>
                </span>
              );
            },
          },
          { header: 'Owner', hide: 'xl', cell: (r) => <Person name={r.owner_name} /> },
        ]}
      />
    </>
  );
}

function DueMeta({ due, today, done }: { due: string; today: string; done?: boolean }) {
  const days = daysFrom(today, due);
  return (
    <span className="whitespace-nowrap">
      <span className="block text-slate-700">{fmtDate(due)}</span>
      {!done && <span className={days < 0 ? 'text-xs font-semibold text-accent-600' : days === 0 ? 'text-xs font-semibold text-amber-600' : 'text-xs text-slate-500'}>{relDays(days)}</span>}
    </span>
  );
}

function BatchCell({ order, item, editable }: { order: Row; item: Row; editable: boolean }) {
  const { data } = useGet<Row>('/batches', { product_id: item.product_id, usable: 1, pageSize: 100 });
  const allocate = useAction((batch_id: number | null) => api(`/orders/${order.id}/items/${item.id}`, { method: 'PATCH', body: { batch_id } }), { success: 'Lot allocation updated', silent: true });
  if (!item.batch_tracked) return <span className="text-xs text-slate-500">Stock item</span>;
  const batches: Row[] = data?.items ?? [];
  return (
    <div className="flex items-center gap-2">
      <select className="input w-44" disabled={!editable || allocate.isPending} value={item.batch_id ?? ''} onChange={(e) => allocate.mutate(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Allocate lot…</option>
        {item.batch_id && item.batch_no && <option value={item.batch_id}>{item.batch_no}</option>}
        {batches.filter((b) => b.id !== item.batch_id).map((b) => (
          <option key={b.id} value={b.id}>{b.batch_no} · {num(b.qty_available)} left{b.expiry_date ? ` · exp ${fmtDate(b.expiry_date)}` : ''}</option>
        ))}
      </select>
      {item.batch_id && editable && <Button size="sm" variant="ghost" onClick={() => allocate.mutate(null)}>Clear</Button>}
    </div>
  );
}

const PAYMENT_MODES = ['NEFT/RTGS', 'Cheque', 'LC', 'Wire (SWIFT)', 'UPI', 'Cash'];

export function OrderDetail() {
  const { id } = useParams();
  const orderId = Number(id);
  const { can, user } = useSession();
  const meta = useMeta().data;
  const navigate = useNavigate();
  const { data: order, isLoading, isError, error } = useGet<Row>(orderId ? `/orders/${orderId}` : null);
  const [editing, setEditing] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [inspOpen, setInspOpen] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const patch = useAction((body: Row) => api(`/orders/${orderId}`, { method: 'PATCH', body }), { success: 'Order updated', onSuccess: () => { setEditing(false); setInspOpen(false); }, silent: true });
  const pay = useAction((body: Row) => api(`/orders/${orderId}/payments`, { method: 'POST', body }), { success: 'Payment recorded', onSuccess: () => setPayOpen(false), silent: true });
  const removePay = useAction((paymentId: number) => api(`/orders/${orderId}/payments/${paymentId}`, { method: 'DELETE' }), { success: 'Payment removed', silent: true });

  if (isError) return <ErrorNote error={error} />;
  if (isLoading || !order || !meta) return <Loading />;
  const items: Row[] = order.items ?? [];
  const receivedPct = Number(order.total) > 0 ? (Number(order.amount_received) / Number(order.total)) * 100 : 0;
  const beforeDispatch = !['dispatched', 'delivered', 'closed', 'cancelled'].includes(order.status);
  const nextStatus = ORDER_FLOW[ORDER_FLOW.indexOf(order.status) + 1];
  const inspectionGate = order.inspection_agency !== 'none' && order.inspection_status !== 'passed';
  const unallocated = items.filter((i) => i.batch_tracked && !i.is_service && !i.batch_id).length;

  return (
    <>
      <PageHeader
        title={order.order_no}
        subtitle={`${order.account_name}${order.po_number ? ` · PO ${order.po_number}` : ''}`}
        actions={
          <>
            <Button icon={ArrowLeft} onClick={() => navigate('/orders')}>All orders</Button>
            <Button icon={Eye} onClick={() => viewPdf(`/orders/${order.id}/invoice`).catch((e) => toast.error(e.message))}>View invoice</Button>
            <Button icon={Download} onClick={() => download(`/orders/${order.id}/invoice`, `${order.order_no}-invoice.pdf`).catch((e) => toast.error(e.message))}>Invoice PDF</Button>
            {can('orders', 'u') && beforeDispatch && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit / move</Button>}
          </>
        }
      />

      <div className="mb-4 grid shrink-0 gap-3 sm:grid-cols-3">
        <Stat icon={IndianRupee} tone="green" label="Order value" value={money(order.total, order.currency)} sub={order.inspection_agency !== 'none' ? `${order.inspection_agency} inspection` : 'No agency inspection'} />
        <Stat icon={HandCoins} tone={order.balance > 0.5 ? 'amber' : 'green'} label="Received" value={money(order.amount_received, order.currency)} sub={order.balance > 0.5 ? `${money(order.balance, order.currency)} outstanding` : 'Fully paid'} />
        <Stat icon={Truck} label="Delivery due" value={order.delivery_due ? fmtDate(order.delivery_due) : '—'} sub={order.delivery_due ? relDays(daysFrom(meta.today, order.delivery_due)) : 'Not promised'} tone={order.delivery_due && daysFrom(meta.today, order.delivery_due) < 0 && beforeDispatch ? 'red' : 'brand'} />
      </div>

      {order.status === 'cancelled' ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">This order is cancelled and can no longer change.</div>
      ) : (
        <div className="card mb-4 px-4 py-4"><Stepper steps={ORDER_FLOW.map((s) => ({ id: s, label: FLOW_LABEL[s] }))} current={order.status} /></div>
      )}

      {beforeDispatch && inspectionGate && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <ShieldAlert className="size-5 shrink-0" />
          <span className="flex-1">{order.inspection_agency} inspection is <b>{order.inspection_status}</b> — dispatch is blocked until it passes.</span>
          {can('orders', 'u') && <Button size="sm" variant="primary" icon={BadgeCheck} onClick={() => setInspOpen(true)}>Mark inspection passed</Button>}
        </div>
      )}
      {beforeDispatch && unallocated > 0 && (
        <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">Allocate a QC-passed production lot to {unallocated} item(s) before dispatch — the system checks this for you.</div>
      )}

      <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto pr-1 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Items & lot allocation" flush>
            {items.length === 0 ? <Empty icon={Truck} title="No items on this order" /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase"><tr><th className="th">Item</th><th className="th">Qty × rate</th><th className="th">Lot</th><th className="th text-right">Amount</th></tr></thead>
                  <tbody className="divide-y divide-slate-200/60">
                    {items.map((i) => (
                      <tr key={i.id}>
                        <td className="td"><span className="block font-medium text-slate-900">{i.description}</span><span className="text-xs text-slate-500">{[i.sku, i.hsn_code && `HSN ${i.hsn_code}`, i.unit].filter(Boolean).join(' · ')}{i.discount_percent ? ` · ${i.discount_percent}% off` : ''}</span></td>
                        <td className="td whitespace-nowrap">{num(i.qty)} × {money(i.rate, order.currency)}</td>
                        <td className="td">{i.is_service ? <span className="text-xs text-slate-500">Service</span> : <BatchCell order={order} item={i} editable={can('orders', 'u') && beforeDispatch} />}</td>
                        <td className="td text-right font-medium whitespace-nowrap">{money(i.amount, order.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Payments" actions={can('payments', 'c') && order.status !== 'cancelled' && <Button size="sm" variant="primary" icon={Banknote} onClick={() => setPayOpen(true)}>Record payment</Button>}>
            <div className="mb-4">
              <div className="flex justify-between text-sm"><span className="text-slate-500">Received of {money(order.total, order.currency)}</span><span className="font-medium">{Math.round(receivedPct)}%</span></div>
              <Progress value={receivedPct} tone={order.balance <= 0.5 ? 'green' : 'amber'} className="mt-1.5" />
            </div>
            {(order.payments ?? []).length === 0 ? <Empty icon={Banknote} title="No payments yet" /> : (
              <ul className="divide-y divide-slate-200/60">
                {(order.payments ?? []).map((p: Row) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-slate-800">{money(p.amount, order.currency)}</span>
                      <span className="block text-xs text-slate-500">{fmtDate(p.paid_on)} · {p.mode || '—'}{p.reference ? ` · ${p.reference}` : ''}</span>
                    </span>
                    {can('payments', 'r') && (
                      <>
                        <Button size="sm" variant="secondary" icon={Eye} onClick={() => viewPdf(`/orders/${order.id}/payments/${p.id}/receipt`).catch((e) => toast.error(e.message))}>Receipt</Button>
                        <Button size="sm" variant="secondary" icon={Download} onClick={() => download(`/orders/${order.id}/payments/${p.id}/receipt`, `receipt-${p.id}.pdf`).catch((e) => toast.error(e.message))}>PDF</Button>
                      </>
                    )}
                    {user.role === 'admin' && (
                      <Button size="sm" variant="danger" icon={Trash2} onClick={() => confirm({ title: 'Remove payment?', message: 'The received amount and balance will be recalculated.', confirmLabel: 'Remove', danger: true, onConfirm: () => removePay.mutate(p.id) })}>Remove</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Follow-ups & notes"><ActivityPanel type="order" id={order.id} /></Card>
        </div>

        <div className="space-y-4">
          <Card title="Order details" actions={<Status value={order.status} label={FLOW_LABEL[order.status] ?? order.status} />}>
            <DefList
              columns={1}
              items={[
                ['Customer', <Link key="a" className="text-brand-600 hover:underline" to={`/accounts/${order.account_id}`}>{order.account_name}</Link>],
                ['Quotation', order.quotation_id && <Link key="q" className="text-brand-600 hover:underline" to={`/quotations/${order.quotation_id}`}>{order.quote_no}</Link>],
                ['PO number', order.po_number],
                ['PO date', fmtDate(order.po_date)],
                ['Order date', fmtDate(order.order_date)],
                ['Delivery due', order.delivery_due && <DueMeta key="d" due={order.delivery_due} today={meta.today} done={!beforeDispatch} />],
                ['Inspection', order.inspection_agency === 'none' ? 'None' : `${order.inspection_agency} — ${order.inspection_status}`],
                ['Inspection cert', order.inspection_cert_no],
                ['Transporter', order.transporter],
                ['LR no.', order.lr_no],
                ['E-way bill', order.eway_bill_no],
                ['Dispatched on', fmtDate(order.dispatched_on)],
                ['Delivered on', fmtDate(order.delivered_on)],
                ['Owner', <Person key="o" name={order.owner_name} />],
                ['Notes', order.notes],
              ]}
            />
          </Card>

          {can('orders', 'u') && beforeDispatch && (
            <Card title="Move order forward">
              <div className="flex flex-wrap gap-2">
                {nextStatus && (
                  <Button variant="primary" icon={Truck} onClick={() => confirm({ title: `Move to ${FLOW_LABEL[nextStatus]}?`, message: nextStatus === 'dispatched' ? 'Dispatch deducts stock from the allocated lots and cannot be undone here.' : `This order will move to ${FLOW_LABEL[nextStatus]}.`, confirmLabel: nextStatus === 'dispatched' ? 'Dispatch' : 'Move', onConfirm: () => patch.mutate({ status: nextStatus }) })}>
                    {nextStatus === 'dispatched' ? 'Dispatch now' : `Move to ${FLOW_LABEL[nextStatus]}`}
                  </Button>
                )}
                <Button icon={Pencil} onClick={() => setEditing(true)}>Edit details</Button>
                <Button variant="danger" onClick={() => confirm({ title: 'Cancel order?', message: 'A cancelled order stops here and no stock is deducted.', confirmLabel: 'Cancel order', danger: true, onConfirm: () => patch.mutate({ status: 'cancelled' }) })}>Cancel order</Button>
              </div>
              {nextStatus === 'dispatched' && inspectionGate && <p className="mt-3 text-xs text-amber-800">Dispatch will be blocked until inspection passes.</p>}
            </Card>
          )}

          <Card title="History" flush>
            {(order.history ?? []).length === 0 ? <p className="px-4 py-5 text-sm text-slate-500">No history yet.</p> : (
              <ul className="divide-y divide-slate-50 px-4">
                {(order.history ?? []).map((h: Row, i: number) => (
                  <li key={i} className="py-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{h.user_name}</span> · {h.action} · {new Date(h.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    {h.summary && <span className="block text-slate-500">{h.summary}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Modal open={editing && Boolean(order)} onClose={() => setEditing(false)} title="Edit order" size="lg">
        <RecordForm isEdit fields={orderFields(meta)} initial={order} onSubmit={(v) => patch.mutateAsync(v)} onCancel={() => setEditing(false)} />
      </Modal>
      <Modal open={inspOpen} onClose={() => setInspOpen(false)} title="Mark inspection passed" subtitle={`${order.inspection_agency} inspection`}>
        <RecordForm
          fields={[{ name: 'inspection_cert_no', label: 'Inspection certificate no.', required: true, full: true }]}
          initial={{ inspection_cert_no: order.inspection_cert_no ?? '' }}
          onSubmit={(v) => patch.mutateAsync({ inspection_status: 'passed', inspection_cert_no: v.inspection_cert_no }) as unknown as Promise<void>}
          onCancel={() => setInspOpen(false)}
          submitLabel="Mark passed"
        />
      </Modal>
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Record payment" subtitle={`Balance due ${money(order.balance, order.currency)}`}>
        <RecordForm
          fields={[
            { name: 'paid_on', label: 'Received on', type: 'date', required: true },
            { name: 'amount', label: `Amount (${order.currency})`, type: 'number', min: 0.01, required: true },
            { name: 'mode', label: 'Mode', type: 'select', options: toOptions(PAYMENT_MODES) },
            { name: 'reference', label: 'Reference / UTR / cheque no.' },
          ]}
          initial={{ paid_on: meta.today, mode: 'NEFT/RTGS' }}
          onSubmit={(v) => pay.mutateAsync(v)}
          onCancel={() => setPayOpen(false)}
          submitLabel="Record payment"
        />
      </Modal>
      {confirmDialog}
          </>
  );
}
