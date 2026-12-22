import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CalendarPlus, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { useSession } from '../lib/auth';
import { compactInr, fmtDate, relDays, daysFrom, num } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { ActivityPanel } from '../components/activity';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { CandidatePicker } from '../components/pickers';
import { Drawer, Modal } from '../components/overlay';
import { History, OwnerToggle } from '../components/record';
import { Button, DefList, Loading, PageHeader, Person, Status } from '../components/ui';

function amcFields(meta: Meta, lk: { accounts?: Row[]; products?: Row[]; employees?: Row[] }): FieldDef[] {
  return [
    { name: 'account_id', label: 'Customer', type: 'select', required: true, options: idOptions(lk.accounts as any, (a: any) => a.name) },
    { name: 'title', label: 'Contract title', required: true, full: true, placeholder: 'Lubricator AMC — Pune Metro, 42 units' },
    { name: 'product_id', label: 'Equipment', type: 'select', options: idOptions(lk.products as any, (p: any) => `${p.sku} — ${p.name}`), placeholder: 'None' },
    { name: 'units', label: 'Units under AMC', type: 'number', min: 1 },
    { name: 'site', label: 'Site', full: true },
    { name: 'start_date', label: 'Start date', type: 'date', required: true },
    { name: 'end_date', label: 'End date', type: 'date', required: true },
    { name: 'value', label: 'Contract value (₹)', type: 'number', min: 0 },
    { name: 'visit_frequency_days', label: 'Visit every (days)', type: 'number', min: 7 },
    { name: 'next_visit_date', label: 'Next visit due', type: 'date' },
    { name: 'owner_id', label: 'Owner', type: 'select', options: idOptions(lk.employees as any, (e: any) => e.name), placeholder: 'Me' },
    { name: 'cancelled', label: 'Cancelled', type: 'checkbox' },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];
}

function ScheduleVisitModal({ contract, onClose }: { contract: Row | null; onClose: () => void }) {
  const meta = useMeta().data;
  const navigate = useNavigate();
  const [date, setDate] = useState(meta?.today ?? '');
  const [assignee, setAssignee] = useState<number | null>(null);
  const schedule = useAction((body: Row) => api<Row>(`/amc/${contract!.id}/schedule-visit`, { method: 'POST', body }), {
    success: 'Visit scheduled as a service job',
    onSuccess: (ticket) => { onClose(); navigate(`/service?open=${ticket.id}`); },
    silent: true,
  });
  return (
    <Modal open={contract !== null} onClose={onClose} title="Schedule AMC visit" subtitle={contract ? `${contract.contract_no} · ${contract.title}` : undefined}>
      {contract && meta && (
        <div className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Visit date *</span>
            <input className="input" type="date" required value={date} min={contract.start_date} max={contract.end_date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <CandidatePicker type="Preventive Maintenance" date={date || meta.today} value={assignee} onChange={setAssignee} />
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" icon={CalendarPlus} loading={schedule.isPending} disabled={!date} onClick={() => schedule.mutate({ date, assigned_to: assignee })}>Schedule visit</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function AmcDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useSession();
  const meta = useMeta().data;
  const lk = { accounts: useLookup('accounts').data, products: useLookup('products').data, employees: useLookup('employees').data };
  const { data } = useGet<Row>(id ? `/amc/${id}` : null);
  const [editing, setEditing] = useState(false);
  const [scheduling, setScheduling] = useState<Row | null>(null);
  const update = useAction((body: Row) => api(`/amc/${id}`, { method: 'PATCH', body }), { success: 'Contract updated', onSuccess: () => setEditing(false), silent: true });
  if (id === null) return null;
  const contract = data?.id === id ? data : null;
  return (
    <>
      <Drawer
        open
        onClose={() => { setEditing(false); onClose(); }}
        title={contract ? contract.title : 'AMC contract'}
        subtitle={contract && (<>{contract.contract_no} · <Status value={contract.cancelled ? 'cancelled' : contract.state} /></>)}
        footer={contract && !editing && (
          <>
            {can('tickets', 'c') && !contract.cancelled && <Button variant="primary" icon={CalendarPlus} onClick={() => setScheduling(contract)}>Schedule visit</Button>}
            {can('amc', 'u') && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}
          </>
        )}
        wide
      >
        {!contract || !meta ? <Loading /> : editing ? (
          <RecordForm isEdit fields={amcFields(meta, lk)} initial={contract} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />
        ) : (
          <div className="space-y-5">
            {contract.state === 'expiring' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">This contract ends {relDays(contract.days_to_expiry)} ({fmtDate(contract.end_date)}) — start the renewal conversation now.</p>}
            {contract.state === 'expired' && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">This contract expired {relDays(contract.days_to_expiry)}. Visits cannot be scheduled under it.</p>}
            <DefList
              items={[
                ['Customer', <Link key="a" className="text-brand-600 hover:underline" to={`/accounts/${contract.account_id}`}>{contract.account_name}</Link>],
                ['Equipment', contract.product_name],
                ['Units', contract.units ? num(contract.units) : null],
                ['Site', contract.site],
                ['Period', `${fmtDate(contract.start_date)} – ${fmtDate(contract.end_date)}`],
                ['Value', contract.value ? compactInr(contract.value) : null],
                ['Visit every', contract.visit_frequency_days ? `${contract.visit_frequency_days} days` : null],
                ['Next visit', contract.next_visit_date ? `${fmtDate(contract.next_visit_date)} (${relDays(contract.visit_in_days)})` : 'Not set'],
                ['Visits done', num(contract.visits)],
                ['Owner', <Person key="o" name={contract.owner_name} />],
                ['Days to expiry', contract.days_to_expiry !== null && contract.days_to_expiry !== undefined ? relDays(contract.days_to_expiry) : null],
              ]}
            />
            {contract.notes && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-700">{contract.notes}</p>}
            <hr className="border-slate-200/70" />
            <ActivityPanel type="amc" id={contract.id} />
            <History entity="amc" id={contract.id} />
          </div>
        )}
      </Drawer>
      <ScheduleVisitModal contract={scheduling} onClose={() => setScheduling(null)} />
          </>
  );
}

export function Amc() {
  const { can } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const lk = { accounts: useLookup('accounts').data, products: useLookup('products').data, employees: useLookup('employees').data };
  const create = useAction((body: Row) => api<Row>('/amc', { method: 'POST', body }), { success: (r: Row) => `${r.contract_no} created`, onSuccess: (r) => url.set({ new: null, open: r.id }), silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="AMC Contracts"
        subtitle="Annual maintenance contracts with scheduled visits — resolving a visit starts the next due date automatically."
        actions={can('amc', 'c') && <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>New contract</Button>}
      />
      <ResourceList
        path="/amc"
        tabs={[
          { id: 'active', label: 'Active', params: { state: 'active' } },
          { id: 'expiring', label: 'Expiring in 60 days', params: { state: 'expiring' } },
          { id: 'expired', label: 'Expired', params: { state: 'expired' } },
          { id: 'all', label: 'All' },
        ]}
        filters={[{ name: 'account_id', label: 'Customer', options: idOptions(lk.accounts, (a) => a.name) }]}
        toolbar={<OwnerToggle />}
        searchPlaceholder="Contract no, title, site, customer…"
        onRowClick={(r) => drawer.open(r.id)}
        columns={[
          {
            header: 'Contract',
            cell: (r) => (<div className="max-w-72"><p className="truncate font-medium text-slate-900">{r.title}</p><p className="truncate text-xs text-slate-500">{r.contract_no} · {r.account_name}</p></div>),
          },
          { header: 'Equipment', hide: 'lg', cell: (r) => <span className="max-w-48 truncate">{r.product_name || '—'}{r.units ? ` × ${num(r.units)}` : ''}</span> },
          { header: 'Ends', sort: 'end', hide: 'md', cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.end_date)}<span className="block text-xs text-slate-500">{relDays(r.days_to_expiry)}</span></span> },
          { header: 'Value', sort: 'value', hide: 'xl', cell: (r) => r.value ? compactInr(r.value) : '—' },
          { header: 'Next visit', sort: 'visit', hide: 'lg', cell: (r) => r.next_visit_date ? <span className={daysFrom(meta.today, r.next_visit_date) < 0 ? 'font-semibold text-accent-600' : ''}>{fmtDate(r.next_visit_date)}</span> : '—' },
          { header: 'Visits', hide: 'xl', cell: (r) => num(r.visits) },
          { header: 'State', cell: (r) => <Status value={r.cancelled ? 'cancelled' : r.state} /> },
        ]}
      />
      <AmcDrawer id={drawer.id} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="New AMC contract" size="lg">
        <RecordForm fields={amcFields(meta, lk)} initial={{ visit_frequency_days: 90, start_date: meta.today }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Create contract" />
      </Modal>
    </>
  );
}
