import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Check, Pencil, Plus, Trash2, Wrench, X } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, api } from '../lib/api';
import { useSession } from '../lib/auth';
import { fmtDate, relDays, daysFrom } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { ActivityPanel } from '../components/activity';
import { FieldGrid, idOptions, toOptions, useForm, type FieldDef } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { CandidatePicker } from '../components/pickers';
import { Drawer, Modal, useConfirm } from '../components/overlay';
import { History } from '../components/record';
import { Button, DefList, Loading, PageHeader, Person, Status } from '../components/ui';

function ticketFields(meta: Meta, lk: { accounts?: Row[]; contracts?: Row[]; products?: Row[] }): FieldDef[] {
  return [
    { name: 'account_id', label: 'Customer', type: 'select', required: true, options: idOptions(lk.accounts as any, (a: any) => a.name), derive: () => ({ contract_id: '' }) },
    { name: 'type', label: 'Job type', type: 'select', required: true, options: toOptions(meta.ticketTypes) },
    { name: 'title', label: 'Job title', required: true, full: true, placeholder: 'NDT testing — Pune–Daund section' },
    { name: 'contract_id', label: 'AMC contract (if any)', type: 'select', options: idOptions(lk.contracts as any, (c: any) => `${c.contract_no} — ${c.title}`), placeholder: 'None' },
    { name: 'product_id', label: 'Related product', type: 'select', options: idOptions(lk.products as any, (p: any) => `${p.sku} — ${p.name}`), placeholder: 'None' },
    { name: 'priority', label: 'Priority', type: 'select', options: toOptions(meta.ticketPriorities) },
    { name: 'scheduled_date', label: 'Scheduled date', type: 'date' },
    { name: 'site_location', label: 'Site location', full: true, placeholder: 'Depot / section / plant' },
    { name: 'description', label: 'Description', type: 'textarea', full: true },
    { name: 'required_cert', label: 'Required certificate', type: 'select', options: toOptions(meta.certTypes), placeholder: 'Auto by job type' },
  ];
}

function statusFields(meta: Meta): FieldDef[] {
  const fields: FieldDef[] = [
    { name: 'status', label: 'Status', type: 'select', options: toOptions(meta.ticketStatuses) },
    { name: 'resolution', label: 'Resolution (required to close)', type: 'textarea', full: true, showIf: (v) => v.status === 'resolved' || v.status === 'closed', required: true },
    ...ticketFields(meta, {}).filter((f) => ['title', 'site_location', 'description', 'priority'].includes(f.name)),
    { name: 'scheduled_date', label: 'Scheduled date', type: 'date' },
  ];
  return fields;
}

function TicketFormModal({ open, onClose, ticket }: { open: boolean; onClose: () => void; ticket?: Row }) {
  const meta = useMeta().data;
  const accounts = useLookup('accounts', null, open).data;
  const products = useLookup('products', null, open).data;
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const isEdit = Boolean(ticket);

  // Hooks below run on every render; meta is guaranteed by the parent page guard.
  const accountIdForContracts = ticket?.account_id;
  const contracts = useLookup('contracts', accountIdForContracts ?? null, open).data;
  const lk = { accounts, contracts, products };
  const fields: FieldDef[] = meta ? (isEdit ? [...ticketFields(meta, lk), { name: 'status', label: 'Status', type: 'select', options: toOptions(meta.ticketStatuses) }, { name: 'resolution', label: 'Resolution (required to resolve)', type: 'textarea', full: true, showIf: (v) => v.status === 'resolved' || v.status === 'closed' }] : ticketFields(meta, lk)) : [];
  const form = useForm(fields, ticket ?? { priority: 'medium', scheduled_date: meta?.today ?? '' });
  const [assignee, setAssignee] = useState<number | null>(ticket?.assigned_to ? Number(ticket.assigned_to) : null);
  const [picked, setPicked] = useState(false);

  useEffect(() => {
    if (picked) return;
    if (assignee !== null && String(form.values.assigned_to ?? '') !== String(assignee)) {
      const f = fields.find((x) => x.name === 'assigned_to');
      if (f) form.set(f, assignee);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignee, picked]);

  if (!open || !meta) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const body: Row = { ...form.values };
      if (picked) body.assigned_to = assignee;
      else if (!isEdit) delete body.assigned_to;
      if (assignee === null && picked) body.assigned_to = null;
      if (isEdit) {
        const changed = form.changed();
        if (picked) changed.assigned_to = assignee;
        await api(`/tickets/${ticket!.id}`, { method: 'PATCH', body: changed });
        toast.success('Job updated');
      } else {
        const created = await api<Row>('/tickets', { method: 'POST', body });
        toast.success(`${created.ticket_no} created`);
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiError) { form.setErrors(err.details); setFormError(err.message); }
      else toast.error((err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? `Edit ${ticket?.ticket_no}` : 'New service job'} size="lg">
      <form onSubmit={submit} className="space-y-4">
        <FieldGrid fields={fields} form={form} />
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-600">Assign engineer — live from HR</p>
          <CandidatePicker
            type={form.values.type}
            date={form.values.scheduled_date || meta.today}
            value={assignee}
            onChange={(id) => { setAssignee(id); setPicked(true); }}
          />
          <p className="mt-1 text-xs text-slate-500">Only engineers who are present (not on leave) and hold the required certificate can be picked. Server re-checks on save.</p>
        </div>
        {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={Wrench} loading={busy}>{isEdit ? 'Save job' : 'Create job'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function ResolveModal({ ticket, onClose }: { ticket: Row | null; onClose: () => void }) {
  const complete = useAction((body: Row) => api(`/tickets/${ticket!.id}`, { method: 'PATCH', body }), { success: 'Job resolved', onSuccess: onClose, silent: true });
  return (
    <Modal open={ticket !== null} onClose={onClose} title="Resolve job" subtitle={ticket?.title} size="md">
      {ticket && (
        <form onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); complete.mutate({ status: 'resolved', resolution: String(data.get('resolution') ?? '') }); }} className="space-y-3">
          <p className="text-sm text-slate-500">Describe the work done — this closes the job and, for AMC visits, starts the next visit clock.</p>
          <textarea name="resolution" required rows={4} className="input" placeholder="Replaced crucible assembly, re-tested 3 joints — all passed…" />
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" icon={Check} loading={complete.isPending}>Mark resolved</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function TicketDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const { data } = useGet<Row>(id ? `/tickets/${id}` : null);
  const [editing, setEditing] = useState(false);
  const [resolving, setResolving] = useState<Row | null>(null);
  const [confirmDialog, confirm] = useConfirm();
  const patch = useAction((body: Row) => api(`/tickets/${id}`, { method: 'PATCH', body }), { success: 'Job updated', silent: true });
  const remove = useAction(() => api(`/tickets/${id}`, { method: 'DELETE' }), { success: 'Job deleted', onSuccess: onClose });
  if (id === null) return null;
  const ticket = data?.id === id ? data : null;
  const done = ticket && ['resolved', 'closed'].includes(ticket.status);
  return (
    <>
      <Drawer
        open
        onClose={() => { setEditing(false); onClose(); }}
        title={ticket ? ticket.title : 'Service job'}
        subtitle={ticket && (<>{ticket.ticket_no} · <Status value={ticket.status} /> <Status value={ticket.priority} /></>)}
        footer={ticket && !editing && (
          <>
            {user.role === 'admin' && <Button variant="danger" icon={Trash2} onClick={() => confirm({ title: 'Delete job?', message: 'This removes the service job record.', confirmLabel: 'Delete', danger: true, onConfirm: () => remove.mutate() })}>Delete</Button>}
            {can('tickets', 'u') && !done && <Button icon={Check} onClick={() => setResolving(ticket)}>Resolve</Button>}
            {can('tickets', 'u') && ticket.status === 'resolved' && <Button variant="primary" icon={Check} onClick={() => patch.mutate({ status: 'closed' })}>Close job</Button>}
            {can('tickets', 'u') && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit / reassign</Button>}
          </>
        )}
      >
        {!ticket || !meta ? <Loading /> : editing ? (
          <TicketFormModal open onClose={() => setEditing(false)} ticket={ticket} />
        ) : (
          <div className="space-y-5">
            {ticket.description && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-700">{ticket.description}</p>}
            {ticket.resolution && <p className="rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><b>Resolution:</b> {ticket.resolution}</p>}
            <DefList
              items={[
                ['Customer', <Link key="a" className="text-brand-600 hover:underline" to={`/accounts/${ticket.account_id}`}>{ticket.account_name}</Link>],
                ['Type', ticket.type],
                ['Site', ticket.site_location],
                ['Product', ticket.product_name],
                ['AMC contract', ticket.contract_id && <Link key="c" className="text-brand-600 hover:underline" to={`/amc?open=${ticket.contract_id}`}>{ticket.contract_no}</Link>],
                ['Assigned to', <Person key="p" name={ticket.assignee_name} />],
                ['Scheduled', ticket.scheduled_date ? `${fmtDate(ticket.scheduled_date)} (${relDays(daysFrom(meta.today, ticket.scheduled_date))})` : 'Not scheduled'],
                ['Required cert', ticket.required_cert],
                ['Priority', <Status key="pr" value={ticket.priority} />],
                ['Status', <Status key="s" value={ticket.status} />],
              ]}
            />
            <hr className="border-slate-200/70" />
            <ActivityPanel type="ticket" id={ticket.id} />
            <History entity="ticket" id={ticket.id} />
          </div>
        )}
      </Drawer>
      <ResolveModal ticket={resolving} onClose={() => setResolving(null)} />
      {confirmDialog}
          </>
  );
}

export function Service() {
  const { can } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const employees = useLookup('employees').data;
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Service Jobs"
        subtitle="Welding, NDT, installation and AMC visits. Assignment checks leave and certificates live from HR."
        actions={can('tickets', 'c') && <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>New job</Button>}
      />
      <ResourceList
        path="/tickets"
        tabs={[
          { id: 'open', label: 'Open', params: { open: 1 } },
          { id: 'mine', label: 'Assigned to me', params: { assigned_me: 1 } },
          { id: 'in-progress', label: 'In progress', params: { status: 'in_progress' } },
          { id: 'resolved', label: 'Resolved', params: { status: 'resolved' } },
          { id: 'closed', label: 'Closed', params: { status: 'closed' } },
          { id: 'all', label: 'All' },
        ]}
        filters={[
          { name: 'type', label: 'Type', options: toOptions(meta.ticketTypes) },
          { name: 'priority', label: 'Priority', options: toOptions(meta.ticketPriorities) },
          { name: 'status', label: 'Status', options: toOptions(meta.ticketStatuses) },
          { name: 'assigned_to', label: 'Engineer', options: idOptions(employees, (e) => e.name) },
        ]}
                searchPlaceholder="Job no, title, customer, site…"
        onRowClick={(r) => drawer.open(r.id)}
        columns={[
          {
            header: 'Job',
            sort: 'created',
            cell: (r) => (<div className="max-w-72"><p className="truncate font-medium text-slate-900">{r.title}</p><p className="truncate text-xs text-slate-500">{r.ticket_no} · {r.account_name}</p></div>),
          },
          { header: 'Type', hide: 'lg', cell: (r) => r.type },
          { header: 'Priority', cell: (r) => <Status value={r.priority} /> },
          {
            header: 'Scheduled',
            sort: 'scheduled',
            hide: 'md',
            cell: (r) => {
              if (!r.scheduled_date) return <span className="text-slate-500">Not scheduled</span>;
              const days = daysFrom(meta.today, r.scheduled_date);
              const done = ['resolved', 'closed'].includes(r.status);
              return <span className={days < 0 && !done ? 'font-semibold text-accent-600' : ''}>{fmtDate(r.scheduled_date)}<span className="block text-xs text-slate-500">{done ? '' : relDays(days)}</span></span>;
            },
          },
          { header: 'Engineer', hide: 'sm', cell: (r) => <Person name={r.assignee_name} /> },
          { header: 'Status', cell: (r) => <Status value={r.status} /> },
        ]}
      />
      <TicketDrawer id={drawer.id} onClose={drawer.close} />
      {url.get('new') === '1' && <TicketFormModal open onClose={() => url.set({ new: null })} />}
          </>
  );
}
