import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AwardIcon, BadgeCheck, Briefcase, CalendarDays, CircleAlert, ClipboardList, Flame, Inbox, Pencil, Plus, SquareKanban, Trophy, Wallet, Wrench } from 'lucide-react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { compactInr, fmtDate, relDays, titleCase } from '../../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../../lib/query';
import type { Row } from '../../lib/types';
import { RecordForm } from '../../components/form';
import { Modal } from '../../components/overlay';
import { ContactActions } from '../../components/record';
import { Avatar, Badge, Button, Card, DefList, Empty, ErrorNote, Loading, PageHeader, Person, Progress, Stat, Status } from '../../components/ui';
import { employeeFields } from './Team';

interface Overview {
  employee: Row;
  on_leave: Row | null;
  certifications: Row[];
  leaves: Row[];
  attendance: Row[];
  workload: Row;
  jobs: Row[];
  performance: Row | null;
  expenses: Row[];
}

export function EmployeeDetail() {
  const { id } = useParams();
  const { can, user } = useSession();
  const meta = useMeta().data;
  const employees = useLookup('employees').data;
  const navigate = useNavigate();
  const query = useGet<Overview>(`/employees/${id}/overview`);
  const [editing, setEditing] = useState(false);
  const update = useAction((body: Row) => api(`/employees/${query.data?.employee.id}`, { method: 'PATCH', body }), { success: 'Employee updated', onSuccess: () => setEditing(false), silent: true });

  if (query.isError) return <ErrorNote error={query.error} />;
  if (!query.data || !meta) return <Loading />;
  const { employee: e, workload: w, performance: p } = query.data;
  const isSelf = e.id === user.employeeId;

  return (
    <>
      <PageHeader
        title={e.name}
        subtitle={`${e.emp_code} · ${e.designation || '—'} · ${e.department} · ${e.location || '—'}`}
        actions={
          <>
            <ContactActions phone={e.phone} email={e.email} size="sm" />
            {can('employees', 'u') && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}
            {can('certifications', 'c') && <Button variant="primary" icon={Plus} onClick={() => navigate(`/hr/certifications?employee_id=${e.id}&new=1`)}>Add certificate</Button>}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Status value={e.status} />
        {e.login_email && <Badge tone={e.login_active ? 'brand' : 'red'}>{e.login_role ? titleCase(e.login_role) : 'Login'} · {e.login_active ? 'active' : 'disabled'}</Badge>}
        {query.data.on_leave && <Badge tone="amber">On {query.data.on_leave.type} leave till {fmtDate(query.data.on_leave.to_date)}</Badge>}
        {isSelf && <Badge tone="green">This is you</Badge>}
        {e.manager_name && <span className="text-sm text-slate-500">Reports to <Person name={e.manager_name} /></span>}
      </div>

      <div className="grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Inbox} label="Open leads (owned)" value={w?.open_leads ?? 0} to="/leads?open=1" />
        <Stat icon={SquareKanban} tone="violet" label="Open deals" value={w?.open_deals ?? 0} sub={compactInr(w?.pipeline)} to="/pipeline" />
        <Stat icon={Wrench} tone="amber" label="Open field jobs" value={w?.open_jobs ?? 0} sub={w?.overdue ? `${w.overdue} overdue follow-up(s)` : 'No overdue follow-ups'} to="/service" />
        <Stat icon={Flame} tone="red" label="Welds done" value={w?.welds ?? 0} sub={w?.weld_defects ? `${w.weld_defects} defective` : 'No defective joints'} to={`/welds?welder_id=${e.id}`} />
      </div>

      <div className="mt-4 grid min-h-0 flex-1 gap-4 overflow-y-auto pr-1 xl:grid-cols-3">
        <div className="space-y-4">
          <Card title="Profile">
            <DefList
              columns={1}
              items={[
                ['Employee code', e.emp_code],
                ['Designation', e.designation],
                ['Department', e.department],
                ['Location', e.location],
                ['Email', e.email],
                ['Phone', e.phone],
                ['Joined', fmtDate(e.date_of_joining)],
                ['Manager', <Person key="m" name={e.manager_name} />],
                ['Login email', e.login_email],
                ['Open tenders', w?.open_tenders],
              ]}
            />
          </Card>

          {p && (
            <Card title="Sales target & incentive" actions={<Trophy className="size-4 text-amber-500" />}>
              <p className="font-display text-2xl font-semibold text-brand-950">{compactInr(p.achieved)}</p>
              <p className="text-sm text-slate-500">of {compactInr(p.target)} annual target · {p.orders} order(s)</p>
              <Progress className="mt-3" value={p.percent ?? 0} tone={(p.percent ?? 0) >= meta.policy.incentiveThresholdPercent ? 'green' : 'brand'} />
              <p className="mt-2 text-xs text-slate-500">{Math.round(p.percent ?? 0)}% achieved · incentive {p.incentive_percent}% starts at {meta.policy.incentiveThresholdPercent}%</p>
              <p className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><AwardIcon className="size-4" /> Incentive payable: <b>{compactInr(p.incentive)}</b></p>
              {can('incentives') && <Link to="/hr/incentives" className="mt-3 inline-block text-sm font-medium text-brand-600 hover:underline">Open targets dashboard →</Link>}
            </Card>
          )}

          <Card title="Assigned field jobs" flush>
            {query.data.jobs.length === 0 ? <Empty icon={Briefcase} title="No open jobs" /> : (
              <ul className="divide-y divide-slate-200/60">
                {query.data.jobs.map((j) => (
                  <li key={j.id}>
                    <Link to={`/service?open=${j.id}`} className="block px-4 py-2.5 hover:bg-slate-50">
                      <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium text-slate-800">{j.title}</span><Status value={j.priority} /></span>
                      <span className="text-xs text-slate-500">{j.ticket_no} · {j.account_name} · {j.scheduled_date ? fmtDate(j.scheduled_date) : 'Not scheduled'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4 xl:col-span-2">
          <Card title="Certificates" subtitle="Used to check eligibility for welding, NDT and other field jobs" flush actions={can('certifications', 'c') && <Button size="sm" icon={Plus} onClick={() => navigate(`/hr/certifications?employee_id=${e.id}&new=1`)}>Add</Button>}>
            {query.data.certifications.length === 0 ? (
              <Empty icon={BadgeCheck} title="No certificates recorded" hint="Welders need a valid Welding Certification and testers NDT Level-II before they can be assigned." />
            ) : (
              <ul className="divide-y divide-slate-200/60">
                {query.data.certifications.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span className="grid size-9 place-items-center rounded-lg bg-brand-50 text-brand-600"><BadgeCheck className="size-4.5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-800">{c.type}</span>
                      <span className="block text-xs text-slate-500">{c.certificate_no || '—'}{c.issued_by ? ` · ${c.issued_by}` : ''} · issued {fmtDate(c.issued_on)}</span>
                    </span>
                    <span className="text-right">
                      <Status value={c.state} />
                      {c.valid_till && <span className="mt-0.5 flex items-center justify-end gap-1 text-xs text-slate-500">till {fmtDate(c.valid_till)} ({relDays(c.days_left)})</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {query.data.certifications.some((c) => c.state === 'expired') && (
              <p className="flex items-start gap-2 border-t border-red-100 bg-red-50 px-4 py-2.5 text-sm text-red-800"><CircleAlert className="mt-0.5 size-4 shrink-0" /> An expired certificate blocks this person from related jobs until renewed.</p>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Leave history" flush>
              {query.data.leaves.length === 0 ? <Empty icon={CalendarDays} title="No leave requests" /> : (
                <ul className="divide-y divide-slate-200/60">
                  {query.data.leaves.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <span className="flex-1"><span className="block font-medium text-slate-800">{l.type} · {l.days} day(s)</span><span className="block text-xs text-slate-500">{fmtDate(l.from_date)} – {fmtDate(l.to_date)}{l.reason ? ` · ${l.reason}` : ''}</span></span>
                      <Status value={l.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Attendance — last 30 days" flush>
              {query.data.attendance.length === 0 ? <Empty icon={ClipboardList} title="No attendance marked" /> : (
                <ul className="max-h-64 divide-y divide-slate-200/60 overflow-y-auto">
                  {query.data.attendance.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                      <span className="w-24 shrink-0 text-slate-500">{fmtDate(a.date)}</span>
                      <Status value={a.status} />
                      <span className="ml-auto text-xs text-slate-500">{a.check_in || ''}{a.check_out ? ` – ${a.check_out}` : ''}{a.location ? ` · ${a.location}` : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {query.data.expenses.length > 0 && (
            <Card title="Recent expenses" flush actions={<Link to="/hr/expenses" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"><Wallet className="size-3.5" /> All expenses</Link>}>
              <ul className="divide-y divide-slate-200/60">
                {query.data.expenses.map((x) => (
                  <li key={x.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="flex-1"><span className="block font-medium text-slate-800">{x.description}</span><span className="block text-xs text-slate-500">{x.claim_no} · {fmtDate(x.spent_on)} · {x.category}</span></span>
                    <span className="font-medium">{compactInr(x.amount)}</span>
                    <Status value={x.status} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit employee" size="lg">
        {editing && <RecordForm isEdit fields={employeeFields(meta, employees)} initial={e} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />}
      </Modal>
          </>
  );
}
