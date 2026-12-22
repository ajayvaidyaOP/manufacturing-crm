import { useState } from 'react';
import { Link } from 'react-router';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useSession } from '../lib/auth';
import { compactInr, fmtDate, relDays } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { ActivityPanel } from '../components/activity';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { Drawer, Modal, useConfirm } from '../components/overlay';
import { History, OwnerToggle } from '../components/record';
import { Badge, Button, cx, DefList, Loading, PageHeader, Person, Status } from '../components/ui';

const EMD_OPTIONS = ['not_required', 'to_pay', 'paid', 'refund_pending', 'refunded', 'forfeited'].map((v) => ({ value: v, label: v.replaceAll('_', ' ') }));

function tenderFields(meta: Meta, lookups: { accounts?: Row[]; employees?: Row[]; opportunities?: Row[] }): FieldDef[] {
  return [
    { name: 'tender_no', label: 'Tender / GeM number', required: true, placeholder: 'e.g. GEM/2026/B/7123456' },
    { name: 'title', label: 'Work description', required: true, full: true },
    { name: 'account_id', label: 'Customer (railway unit)', type: 'select', options: idOptions(lookups.accounts as any, (a: any) => a.name), placeholder: 'Not linked' },
    { name: 'authority', label: 'Authority', placeholder: 'Central Railway — Pune Division' },
    { name: 'portal', label: 'Portal', type: 'select', options: toOptions(meta.tenderPortals) },
    { name: 'category', label: 'Product line', type: 'select', options: toOptions(meta.productCategories) },
    { name: 'publish_date', label: 'Published on', type: 'date' },
    { name: 'due_date', label: 'Bid due date & time', type: 'date', required: true },
    { name: 'opening_date', label: 'Opening date', type: 'date' },
    { name: 'estimated_value', label: 'Estimated value (₹)', type: 'number', min: 0 },
    { name: 'bid_value', label: 'Our bid value (₹)', type: 'number', min: 0 },
    { name: 'emd_amount', label: 'EMD amount (₹)', type: 'number', min: 0 },
    { name: 'emd_mode', label: 'EMD mode', type: 'select', options: toOptions(meta.emdModes) },
    { name: 'emd_status', label: 'EMD status', type: 'select', options: EMD_OPTIONS },
    { name: 'status', label: 'Stage', type: 'select', options: toOptions(meta.tenderStatuses) },
    { name: 'rank', label: 'Our rank (after opening)', placeholder: 'L1, L2…' },
    { name: 'opportunity_id', label: 'Linked deal', type: 'select', options: idOptions(lookups.opportunities as any, (o: any) => `${o.opp_no} — ${o.title}`), placeholder: 'None' },
    { name: 'owner_id', label: 'Owner', type: 'select', options: idOptions(lookups.employees as any, (e: any) => e.name), placeholder: 'Me' },
    { name: 'notes', label: 'Notes (documents, clarifications, site visit…)', type: 'textarea', full: true },
  ];
}

function TenderDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const lookups = { accounts: useLookup('accounts').data, employees: useLookup('employees').data, opportunities: useLookup('opportunities').data };
  const { data } = useGet<Row>(id ? `/tenders/${id}` : null);
  const [editing, setEditing] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const update = useAction((body: Row) => api(`/tenders/${id}`, { method: 'PATCH', body }), { success: 'Tender updated', onSuccess: () => setEditing(false), silent: true });
  const remove = useAction(() => api(`/tenders/${id}`, { method: 'DELETE' }), { success: 'Tender deleted', onSuccess: onClose });
  if (id === null) return null;
  const tender = data?.id === id ? data : null;
  const close = () => {
    setEditing(false);
    onClose();
  };
  const decided = tender && ['awarded', 'lost', 'cancelled'].includes(tender.status);
  return (
    <>
      <Drawer
        open
        onClose={close}
        title={tender ? tender.title : 'Tender'}
        subtitle={tender && (<>{tender.tender_no} · <Status value={tender.status} /> <Status value={tender.emd_status} label={`EMD: ${tender.emd_status?.replaceAll('_', ' ')}`} /></>)}
        footer={
          tender && !editing && (
            <>
              {user.role === 'admin' && (
                <Button variant="danger" icon={Trash2} onClick={() => confirm({ title: 'Delete tender?', message: 'This removes the tender record. EMD tracking history goes with it.', confirmLabel: 'Delete', danger: true, onConfirm: () => remove.mutate() })}>
                  Delete
                </Button>
              )}
              {can('tenders', 'u') && (
                <Button icon={Pencil} onClick={() => setEditing(true)}>
                  Edit
                </Button>
              )}
            </>
          )
        }
      >
        {!tender || !meta ? (
          <Loading />
        ) : editing ? (
          <RecordForm isEdit fields={tenderFields(meta, lookups)} initial={tender} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />
        ) : (
          <div className="space-y-5">
            {tender.is_open && tender.days_left !== null && (
              <p className={cx('rounded-lg px-3 py-2 text-sm', tender.days_left < 0 ? 'bg-red-50 text-red-800' : tender.days_left <= 3 ? 'bg-amber-50 text-amber-900' : 'bg-slate-50 text-slate-700')}>
                {tender.days_left < 0 ? `Due date passed ${-tender.days_left} day(s) ago — update the stage.` : `Bid closes ${relDays(tender.days_left).toLowerCase()} (${fmtDate(tender.due_date)}).`}
              </p>
            )}
            {decided && tender.emd_status === 'refund_pending' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">EMD of {compactInr(tender.emd_amount)} is refundable now — chase the authority and mark it refunded once received.</p>}
            <DefList
              items={[
                ['Authority', tender.authority || tender.account_name],
                ['Portal', tender.portal],
                ['Customer', tender.account_id && <Link key="a" className="text-brand-600 hover:underline" to={`/accounts/${tender.account_id}`}>{tender.account_name || 'View customer'}</Link>],
                ['Product line', tender.category],
                ['Published', fmtDate(tender.publish_date)],
                ['Due', fmtDate(tender.due_date)],
                ['Opening', fmtDate(tender.opening_date)],
                ['Estimated value', tender.estimated_value ? compactInr(tender.estimated_value) : null],
                ['Our bid', tender.bid_value ? compactInr(tender.bid_value) : null],
                ['Rank', tender.rank],
                ['EMD', tender.emd_amount ? `${compactInr(tender.emd_amount)} · ${tender.emd_mode ?? ''}` : '—'],
                ['EMD status', <Status key="e" value={tender.emd_status} />],
                ['Owner', <Person key="o" name={tender.owner_name} />],
                tender.opportunity_id && ['Linked deal', <Link key="d" className="text-brand-600 hover:underline" to={`/pipeline?open=${tender.opportunity_id}`}>Open in pipeline</Link>],
              ]}
            />
            {tender.notes && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-700">{tender.notes}</p>}
            <hr className="border-slate-200/70" />
            <ActivityPanel type="tender" id={tender.id} />
            <History entity="tender" id={tender.id} />
          </div>
        )}
      </Drawer>
      {confirmDialog}
    </>
  );
}

export function Tenders() {
  const { can } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const employees = useLookup('employees').data;
  const lookups = { accounts: useLookup('accounts').data, employees, opportunities: useLookup('opportunities').data };
  const create = useAction((body: Row) => api<Row>('/tenders', { method: 'POST', body }), { success: (r: Row) => `${r.tender_no} added`, onSuccess: (r) => url.set({ new: null, open: r.id }), silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Tenders"
        subtitle="Government and portal bids with a live countdown and EMD money that cannot be forgotten."
        actions={
          can('tenders', 'c') && (
            <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>
              New tender
            </Button>
          )
        }
      />
      <ResourceList
        path="/tenders"
        tabs={[
          { id: 'open', label: 'Open', params: { open: 1 } },
          { id: 'preparing', label: 'Preparing', params: { status: 'preparing' } },
          { id: 'submitted', label: 'Submitted', params: { status: 'submitted' } },
          { id: 'awarded', label: 'Awarded', params: { status: 'awarded' } },
          { id: 'emd', label: 'EMD refunds', params: { emd_status: 'refund_pending' } },
          { id: 'lost', label: 'Lost / cancelled', params: { status: 'lost' } },
          { id: 'all', label: 'All' },
        ]}
        filters={[
          { name: 'portal', label: 'Portal', options: toOptions(meta.tenderPortals) },
          { name: 'status', label: 'Stage', options: toOptions(meta.tenderStatuses) },
          { name: 'emd_status', label: 'EMD', options: EMD_OPTIONS },
          { name: 'owner_id', label: 'Owner', options: idOptions(employees, (e) => e.name) },
        ]}
        toolbar={<OwnerToggle />}
        exportName="tenders"
        searchPlaceholder="Tender no, title, authority…"
        onRowClick={(r) => drawer.open(r.id)}
        empty="No tenders here"
        columns={[
          {
            header: 'Tender',
            sort: 'tender',
            cell: (r) => (
              <div className="max-w-80">
                <p className="truncate font-medium text-slate-900">{r.title}</p>
                <p className="truncate text-xs text-slate-500">{r.tender_no} · {r.authority || r.account_name || '—'}</p>
              </div>
            ),
          },
          {
            header: 'Due',
            sort: 'due',
            cell: (r) => r.is_open ? (
              <span className="whitespace-nowrap">
                <span className="block font-medium text-slate-800">{fmtDate(r.due_date)}</span>
                <span className={cx('text-xs', r.days_left < 0 ? 'font-semibold text-accent-600' : r.days_left <= 3 ? 'font-semibold text-amber-600' : 'text-slate-500')}>{relDays(r.days_left)}</span>
              </span>
            ) : <span className="text-slate-500">{fmtDate(r.due_date)}</span>,
          },
          { header: 'Est. value', sort: 'value', hide: 'lg', cell: (r) => <span className="whitespace-nowrap">{r.estimated_value ? compactInr(r.estimated_value) : '—'}</span> },
          { header: 'Our bid', hide: 'xl', cell: (r) => <span className="whitespace-nowrap">{r.bid_value ? compactInr(r.bid_value) : '—'}</span> },
          {
            header: 'EMD',
            hide: 'md',
            cell: (r) => r.emd_amount ? (
              <span className="whitespace-nowrap">
                <span className="block">{compactInr(r.emd_amount)}</span>
                <Status value={r.emd_status} label={r.emd_status?.replaceAll('_', ' ')} />
              </span>
            ) : <span className="text-slate-500">—</span>,
          },
          { header: 'Stage', cell: (r) => <Status value={r.status} /> },
          { header: 'Owner', hide: 'xl', cell: (r) => <Person name={r.owner_name} /> },
          { header: 'Rank', hide: 'lg', cell: (r) => r.rank ? <Badge tone="brand">{r.rank}</Badge> : '—' },
        ]}
      />
      <TenderDrawer id={drawer.id} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="New tender" size="lg">
        <RecordForm fields={tenderFields(meta, lookups)} initial={{ status: 'identified', emd_status: 'to_pay' }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Add tender" />
      </Modal>
    </>
  );
}
