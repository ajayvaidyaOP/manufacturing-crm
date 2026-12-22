import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, Check, CircleAlert, Pencil, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { fmtDate, relDays } from '../../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../../lib/query';
import type { Row } from '../../lib/types';
import { idOptions, RecordForm, toOptions } from '../../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../../components/list';
import { Drawer, Modal } from '../../components/overlay';
import { Avatar, Button, DefList, Loading, PageHeader, Status } from '../../components/ui';

function LeaveDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const { data } = useGet<Row>(id ? `/leaves/${id}` : null);
  const [notice, setNotice] = useState<string | null>(null);
  const decide = useAction((variables: { id: number; status: string }) => api<{ leave: Row; conflicts: { jobs: Row[]; followUps: Row[] } }>(`/leaves/${variables.id}/decide`, { method: 'POST', body: { status: variables.status } }), {
    success: (r) => (r.leave.status === 'approved' ? 'Leave approved' : 'Leave rejected'),
    onSuccess: (r) => {
      const { jobs, followUps } = r.conflicts;
      if (r.leave.status === 'approved' && (jobs.length || followUps.length)) {
        setNotice(`${jobs.length} field job(s) and ${followUps.length} follow-up(s) fall inside this leave — please reassign them before the dates arrive.`);
      } else setNotice(null);
    },
    silent: true,
  });
  const cancel = useAction(() => api(`/leaves/${id}/cancel`, { method: 'POST' }), { success: 'Leave cancelled', onSuccess: onClose });
  if (id === null) return null;
  const leave = data?.id === id ? data : null;
  const own = leave && leave.employee_id === user.employeeId;
  const canDecide = leave && leave.status === 'pending' && can('leaves', 'a') && !own;
  return (
    <Drawer
      open
      onClose={() => { setNotice(null); onClose(); }}
      title={leave ? `${leave.type} leave — ${leave.employee_name}` : 'Leave request'}
      subtitle={leave && (<>{fmtDate(leave.from_date)} – {fmtDate(leave.to_date)} · <Status value={leave.status} /></>)}
      footer={leave && (
        <>
          {own && <span className="mr-auto text-xs text-slate-400">You cannot approve your own request.</span>}
          {leave.status === 'pending' && canDecide && (
            <>
              <Button variant="danger" icon={X} loading={decide.isPending} onClick={() => decide.mutate({ id: leave.id, status: 'rejected' })}>Reject</Button>
              <Button variant="success" icon={Check} loading={decide.isPending} onClick={() => decide.mutate({ id: leave.id, status: 'approved' })}>Approve</Button>
            </>
          )}
          {['pending', 'approved'].includes(leave.status) && (own || can('attendance', 'c')) && (
            <Button variant="danger" onClick={() => cancel.mutate()}>Cancel leave</Button>
          )}
        </>
      )}
    >
      {!leave || !meta ? <Loading /> : (
        <div className="space-y-5">
          {notice && <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"><CircleAlert className="mt-0.5 size-4 shrink-0" />{notice}</p>}
          <DefList
            items={[
              ['Employee', <Link key="e" className="text-brand-600 hover:underline" to={`/hr/employees/${leave.employee_id}`}>{leave.employee_name}</Link>],
              ['Department', leave.department],
              ['Type', leave.type],
              ['Duration', `${leave.days} working day(s)`],
              ['From', `${fmtDate(leave.from_date)} (${relDays(Math.round((new Date(leave.from_date).getTime() - new Date(meta.today).getTime()) / 86400000))})`],
              ['To', fmtDate(leave.to_date)],
              ['Reason', leave.reason],
              ['Status', <Status key="s" value={leave.status} />],
              leave.decided_by_name && ['Decided by', `${leave.decided_by_name} · ${leave.decided_at ? new Date(leave.decided_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}`],
            ]}
          />
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">Approving leave automatically blocks this person from being assigned field jobs on those dates, and surfaces any jobs or follow-ups that need a new owner.</p>
        </div>
      )}
          </Drawer>
  );
}

export function Leave() {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const employees = useLookup('employees').data;
  const hrCanApplyForOthers = can('attendance', 'c');
  const apply = useAction((body: Row) => api('/leaves', { method: 'POST', body }), { success: 'Leave request submitted', onSuccess: () => url.set({ new: null }), silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Leave"
        subtitle="Apply in seconds; approving a request flags any field jobs and follow-ups that need cover."
        actions={<Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>Apply for leave</Button>}
      />
      <ResourceList
        path="/leaves"
        tabs={[
          { id: 'pending', label: 'Pending', params: { status: 'pending' } },
          { id: 'approved', label: 'Approved', params: { status: 'approved' } },
          { id: 'rejected', label: 'Rejected', params: { status: 'rejected' } },
          { id: 'cancelled', label: 'Cancelled', params: { status: 'cancelled' } },
          { id: 'all', label: 'All' },
        ]}
        filters={[
          { name: 'status', label: 'Status', options: toOptions(['pending', 'approved', 'rejected', 'cancelled']) },
          { name: 'employee_id', label: 'Employee', options: idOptions(employees, (e) => e.name) },
        ]}
        searchPlaceholder="Employee, reason…"
        onRowClick={(r) => drawer.open(r.id)}
        empty="No leave requests"
        columns={[
          {
            header: 'Employee',
            cell: (r) => (
              <span className="flex items-center gap-3">
                <Avatar name={r.employee_name} />
                <span><span className="block font-medium text-slate-900">{r.employee_name}{r.employee_id === user.employeeId && ' (you)'}</span><span className="block text-xs text-slate-500">{r.department}</span></span>
              </span>
            ),
          },
          { header: 'Type', hide: 'lg', cell: (r) => r.type },
          { header: 'Dates', sort: 'from', cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.from_date)} – {fmtDate(r.to_date)}<span className="block text-xs text-slate-400">{r.days} working day(s)</span></span> },
          { header: 'Reason', hide: 'xl', cell: (r) => <span className="line-clamp-2 max-w-56 text-xs text-slate-600">{r.reason || '—'}</span> },
          { header: 'Status', cell: (r) => <Status value={r.status} /> },
          { header: 'Decided by', hide: 'md', cell: (r) => r.decided_by_name || '—' },
        ]}
      />
      <LeaveDrawer id={drawer.id} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="Apply for leave">
        <RecordForm
          fields={[
            ...(hrCanApplyForOthers ? [{ name: 'employee_id', label: 'Employee', type: 'select' as const, options: idOptions(employees, (e) => e.name), placeholder: 'Myself' }] : []),
            { name: 'type', label: 'Leave type', type: 'select', required: true, options: toOptions(meta.leaveTypes) },
            { name: 'from_date', label: 'From', type: 'date', required: true },
            { name: 'to_date', label: 'To', type: 'date', required: true },
            { name: 'reason', label: 'Reason', type: 'textarea', full: true },
          ]}
          initial={{ type: 'Casual', from_date: meta.today }}
          onSubmit={(v) => apply.mutateAsync(v)}
          onCancel={() => url.set({ new: null })}
          submitLabel="Submit request"
        />
        <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-400"><CalendarDays className="mt-0.5 size-3.5 shrink-0" /> Weekly offs are excluded automatically. Requests over 60 working days go through HR directly.</p>
              </Modal>
    </>
  );
}
