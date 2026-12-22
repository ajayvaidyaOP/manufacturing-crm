import { useMemo, useState } from 'react';
import { LogIn, LogOut, Pencil } from 'lucide-react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { useAction, useGet, useMeta } from '../../lib/query';
import type { Row } from '../../lib/types';
import { RecordForm } from '../../components/form';
import { useUrlState } from '../../components/list';
import { Modal } from '../../components/overlay';
import { Avatar, Badge, Button, Card, Empty, ErrorNote, Loading, PageHeader, Stat, Status } from '../../components/ui';
import { CalendarCheck, CalendarDays, ClipboardList, MapPin } from 'lucide-react';

export function Attendance() {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const date = url.get('date') || meta?.today || '';
  const day = useGet<{ date: string; items: Row[] }>(date ? '/attendance' : null, { date });
  const mine = useGet<{ today: Row | null; on_leave: Row | null; history: Row[] }>(user.employeeId ? '/attendance/me' : null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [location, setLocation] = useState('');
  const checkIn = useAction((body: Row) => api('/attendance/check-in', { method: 'POST', body }), { success: 'Checked in — have a good day' });
  const checkOut = useAction(() => api('/attendance/check-out', { method: 'POST' }), { success: 'Checked out' });
  const save = useAction((body: Row) => api('/attendance', { method: 'PUT', body }), { success: 'Attendance saved', onSuccess: () => setEditing(null), silent: true });

  const counts = useMemo(() => {
    const items = day.data?.items ?? [];
    return {
      present: items.filter((i) => i.status === 'present').length,
      site: items.filter((i) => i.status === 'site_duty').length,
      wfh: items.filter((i) => i.status === 'wfh').length,
      absent: items.filter((i) => i.status === 'absent').length,
      leave: items.filter((i) => i.leave_type).length,
      unmarked: items.filter((i) => !i.status && !i.leave_type).length,
    };
  }, [day.data]);

  if (!meta) return <Loading />;
  if (day.isError) return <ErrorNote error={day.error} />;

  return (
    <>
      <PageHeader
        title="Attendance"
        subtitle="Mark yourself in from the top bar or here — site duty captures where the work is happening."
        actions={
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Date
            <input className="input w-44" type="date" value={date} onChange={(e) => url.set({ date: e.target.value || null })} />
          </label>
        }
      />

      <div className="mb-4 grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={CalendarCheck} tone="green" label="Present" value={counts.present} sub={fmtDate(date)} />
        <Stat icon={MapPin} tone="blue" label="On site duty" value={counts.site} sub="Marked in from site" />
        <Stat icon={CalendarDays} tone="amber" label="On leave" value={counts.leave} sub={`${counts.wfh} working from home`} />
        <Stat icon={ClipboardList} tone="red" label="Not marked" value={counts.unmarked} sub={`${counts.absent} marked absent`} />
      </div>

      {user.employeeId && mine.data && (
        <Card title="My attendance today" className="mb-4" actions={
          mine.data.on_leave ? <Badge tone="amber">On {mine.data.on_leave.type} leave</Badge> : mine.data.today?.check_out ? <Badge tone="green">{mine.data.today.check_in} – {mine.data.today.check_out}</Badge> : mine.data.today?.check_in ? <Button size="sm" icon={LogOut} loading={checkOut.isPending} onClick={() => checkOut.mutate()}>Check out ({mine.data.today.check_in})</Button> : <span className="hidden" />
        }>
          {mine.data.on_leave ? (
            <p className="text-sm text-slate-600">You are on approved {mine.data.on_leave.type} leave ({fmtDate(mine.data.on_leave.from_date)} – {fmtDate(mine.data.on_leave.to_date)}). Enjoy — HR has it covered.</p>
          ) : mine.data.today?.check_out ? (
            <p className="text-sm text-slate-600">Workday complete: {mine.data.today.check_in} – {mine.data.today.check_out}{mine.data.today.location ? ` · ${mine.data.today.location}` : ''}.</p>
          ) : mine.data.today?.check_in ? (
            <p className="text-sm text-slate-600">Checked in at {mine.data.today.check_in} as <b>{mine.data.today.status.replaceAll('_', ' ')}</b>{mine.data.today.location ? ` · ${mine.data.today.location}` : ''}.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <input className="input max-w-xs" placeholder="Site / location (optional)" value={location} onChange={(e) => setLocation(e.target.value)} />
              <NowButtons onPick={(status: string) => checkIn.mutate({ status, location })} pending={checkIn.isPending} />
            </div>
          )}
          {mine.data.history.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {mine.data.history.slice(0, 7).map((h) => (
                <span key={h.id} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2.5 py-1 text-xs text-slate-600 ring-1 ring-slate-200 ring-inset">
                  {fmtDate(h.date)} · <Status value={h.status} label={h.status?.replaceAll('_', ' ')} />
                </span>
              ))}
            </div>
          )}
        </Card>
      )}

      <Card title={`Team attendance — ${fmtDate(date)}`} flush scroll className="min-h-0 flex-1 overflow-hidden">
        {!day.data ? <Loading /> : day.data.items.length === 0 ? <Empty icon={CalendarCheck} title="No employees found" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase"><tr><th className="th">Employee</th><th className="th">Department</th><th className="th">Status</th><th className="th">In / Out</th><th className="th">Location</th><th className="th" /></tr></thead>
              <tbody className="divide-y divide-slate-200/60">
                {day.data.items.map((r) => (
                  <tr key={r.employee_id}>
                    <td className="td"><span className="flex items-center gap-2.5"><Avatar name={r.name} size="sm" /><span><span className="block font-medium text-slate-900">{r.name}</span><span className="block text-xs text-slate-500">{r.emp_code} · {r.designation}</span></span></span></td>
                    <td className="td">{r.department}</td>
                    <td className="td">{r.leave_type ? <Badge tone="amber">Leave · {r.leave_type}</Badge> : r.status ? <Status value={r.status} label={r.status.replaceAll('_', ' ')} /> : <Badge>Not marked</Badge>}</td>
                    <td className="td whitespace-nowrap text-slate-600">{r.check_in || '—'}{r.check_out ? ` – ${r.check_out}` : ''}</td>
                    <td className="td text-slate-500">{r.location || '—'}</td>
                    <td className="td text-right">{can('attendance', 'u') && <Button size="sm" icon={Pencil} onClick={() => setEditing(r)}>Edit</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Edit attendance" subtitle={editing ? `${editing.name} · ${fmtDate(date)}` : undefined}>
        {editing && (
          <RecordForm
            fields={[
              { name: 'employee_id', label: 'Employee', required: true, disabled: true },
              { name: 'date', label: 'Date', type: 'date', required: true, disabled: true },
              { name: 'status', label: 'Status', type: 'select', required: true, options: [{ value: 'present', label: 'Present' }, { value: 'site_duty', label: 'Site duty' }, { value: 'wfh', label: 'Work from home' }, { value: 'half_day', label: 'Half day' }, { value: 'absent', label: 'Absent' }] },
              { name: 'check_in', label: 'Check-in', type: 'time' },
              { name: 'check_out', label: 'Check-out', type: 'time' },
              { name: 'location', label: 'Location / site' },
            ]}
            initial={{ employee_id: editing.employee_id, date, status: editing.status ?? 'present', check_in: editing.check_in ?? '', check_out: editing.check_out ?? '', location: editing.location ?? '' }}
            onSubmit={(v) => save.mutateAsync(v)}
            onCancel={() => setEditing(null)}
            submitLabel="Save attendance"
          />
        )}
      </Modal>
    </>
  );
}

function NowButtons({ onPick, pending }: { onPick: (status: string) => void; pending: boolean }) {
  return (
    <>
      <Button variant="success" icon={LogIn} loading={pending} onClick={() => onPick('present')}>Present</Button>
      <Button onClick={() => onPick('site_duty')}>Site duty</Button>
      <Button onClick={() => onPick('wfh')}>Work from home</Button>
    </>
  );
}
