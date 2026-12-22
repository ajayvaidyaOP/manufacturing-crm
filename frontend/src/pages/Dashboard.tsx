import { useState } from 'react';
import { Link } from 'react-router';
import {
  AlarmClock, AwardIcon, BadgeCheck, Boxes, CalendarDays, FlaskConical, Flame, Gavel, HandCoins, IndianRupee, Inbox, MapPin,
  ShieldCheck, SquareKanban, Trophy, Truck, Wrench,
} from 'lucide-react';
import { useSession } from '../lib/auth';
import { compactInr, fmtDate, fmtDay, num, relDays, titleCase } from '../lib/format';
import { useGet, useMeta } from '../lib/query';
import type { Row } from '../lib/types';
import { ActivityItem, CompleteActivityForm } from '../components/activity';
import { Donut, MonthlySalesChart, RankBars } from '../components/charts';
import { Modal } from '../components/overlay';
import { Avatar, Badge, Card, Empty, ErrorNote, Loading, PageHeader, Progress, Stat, Status } from '../components/ui';

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export const activityLink = (a: Row) => {
  const routes: Record<string, string> = {
    lead: `/leads?open=${a.related_id}`, account: `/accounts/${a.related_id}`, opportunity: `/pipeline?open=${a.related_id}`,
    tender: `/tenders?open=${a.related_id}`, quotation: `/quotations/${a.related_id}`, order: `/orders/${a.related_id}`,
    ticket: `/service?open=${a.related_id}`, amc: `/amc?open=${a.related_id}`,
  };
  return a.related_type ? routes[a.related_type] : null;
};

export function Dashboard() {
  const { user, can } = useSession();
  const meta = useMeta().data;
  const query = useGet<Row>('/dashboard');
  const [completing, setCompleting] = useState<Row | null>(null);
  if (query.isError) return <ErrorNote error={query.error} />;
  if (!query.data || !meta) return <Loading />;
  const { kpis, charts, lists, myPerformance, today, fy } = query.data;

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${user.name.split(' ')[0]}`}
        subtitle={`${new Date(`${today}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · FY ${fy}`}
      />

      <div className="grid shrink-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.won && <Stat icon={IndianRupee} tone="green" label={`Sales booked FY ${fy} (ex-GST)`} value={compactInr(kpis.won.value)} sub={`${kpis.won.orders} order(s)`} to="/orders" />}
        {kpis.pipeline && <Stat icon={SquareKanban} label="Open pipeline" value={compactInr(kpis.pipeline.value)} sub={`${kpis.pipeline.count} deals · weighted ${compactInr(kpis.pipeline.weighted)}`} to="/pipeline" />}
        {kpis.receivables !== undefined && <Stat icon={HandCoins} tone="amber" label="Receivables outstanding" value={compactInr(kpis.receivables)} sub={`${kpis.openOrders} order(s) in execution`} to="/orders?tab=due" />}
        {kpis.leads && <Stat icon={Inbox} tone="blue" label="Open leads" value={kpis.leads.open} sub={`${kpis.leads.fresh} new, not yet contacted`} to="/leads" />}
        {kpis.tenders && <Stat icon={Gavel} tone="red" label="Tenders closing in 7 days" value={kpis.tenders.dueSoon} sub={`EMD blocked ${compactInr(kpis.tenders.emdBlocked)}`} to="/tenders" />}
        {kpis.tickets && <Stat icon={Wrench} tone="violet" label="Open service jobs" value={kpis.tickets.open} sub={`${kpis.tickets.critical} high priority · ${kpis.tickets.mine} mine`} to="/service" />}
        {kpis.welds && <Stat icon={Flame} tone="red" label="Welds awaiting NDT" value={kpis.welds.pending} sub={`${kpis.welds.total} joints recorded · ${kpis.welds.defective} defective`} to="/welds" />}
        {kpis.lots && <Stat icon={FlaskConical} tone="amber" label="Lots awaiting QC" value={kpis.lots.awaitingQc} sub={`${kpis.lots.awaitingInspection} awaiting inspection · ${kpis.lots.expiring} expiring`} to="/production" />}
        {kpis.lowStock !== undefined && can('batches') && <Stat icon={Boxes} tone="amber" label="Low-stock products" value={kpis.lowStock} sub="Below reorder level" to="/products?low=1" />}
        {kpis.amcRenewals !== undefined && !kpis.lots && <Stat icon={ShieldCheck} tone="green" label="AMC renewals in 60 days" value={kpis.amcRenewals} to="/amc" />}
        {kpis.pendingLeaves !== undefined && <Stat icon={CalendarDays} tone="violet" label="Leave requests to approve" value={kpis.pendingLeaves} to="/hr/leave?tab=pending" />}
        {kpis.certsExpiring !== undefined && <Stat icon={BadgeCheck} tone="red" label="Certificates expiring / expired" value={kpis.certsExpiring} sub="Within 60 days" to="/hr/certifications?tab=expiring" />}
      </div>

      <div className="mt-4 grid shrink-0 gap-4 xl:grid-cols-3">
        {charts.monthlySales && (
          <Card title="Sales trend" subtitle="Order value booked per month, ex-GST" className="xl:col-span-2">
            <MonthlySalesChart data={charts.monthlySales} height={200} />
          </Card>
        )}
        {charts.pipeline && (
          <Card title="Pipeline by stage" actions={<Link to="/pipeline" className="text-xs font-medium text-brand-600 hover:underline">Open board</Link>}>
            <RankBars data={charts.pipeline.map((p: Row) => ({ label: titleCase(p.stage), value: p.value, sub: `${p.count}` }))} />
          </Card>
        )}
      </div>

      <div className="mt-4 grid min-h-0 flex-1 gap-4 lg:grid-cols-2 xl:grid-cols-3 lg:[grid-auto-rows:minmax(0,1fr)]">
        <Card title="My follow-ups" subtitle="Due today or overdue" flush scroll actions={<Link to="/activities" className="text-xs font-medium text-brand-600 hover:underline">All</Link>}>
          {lists.followUps.length === 0 ? (
            <Empty icon={AlarmClock} title="You're all caught up" />
          ) : (
            <ul className="divide-y divide-slate-200/60 px-4">
              {lists.followUps.map((a: Row) => (
                <ActivityItem
                  key={a.id}
                  activity={{ ...a, status: 'planned' }}
                  today={today}
                  onDone={setCompleting}
                  showLink={activityLink(a) && <Link to={activityLink(a)!} className="text-xs text-brand-600 hover:underline">Open {a.related_type} →</Link>}
                />
              ))}
            </ul>
          )}
        </Card>

        {lists.tenders && (
          <Card title="Tenders closing soon" flush scroll>
            {lists.tenders.length === 0 ? (
              <Empty icon={Gavel} title="No open tenders" />
            ) : (
              <ul className="divide-y divide-slate-200/60">
                {lists.tenders.map((t: Row) => (
                  <li key={t.id}>
                    <Link to={`/tenders?open=${t.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-brand-50/60">
                      <span className={`grid w-12 shrink-0 place-items-center rounded-xl py-1.5 leading-tight ${t.days_left <= 3 ? 'bg-red-50 text-accent-600' : 'bg-brand-50 text-brand-700'}`}>
                        <span className="font-display text-lg font-semibold">{t.days_left}</span>
                        <span className="text-[10px]">days</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">{t.title}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {t.tender_no} · {fmtDay(t.due_date)}
                        </span>
                      </span>
                      <Status value={t.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {lists.myJobs && lists.myJobs.length > 0 && (
          <Card title="My field jobs" flush scroll>
            <ul className="divide-y divide-slate-200/60">
              {lists.myJobs.map((j: Row) => (
                <li key={j.id}>
                  <Link to={`/service?open=${j.id}`} className="block px-4 py-3 transition-colors hover:bg-brand-50/60">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-800">{j.title}</span>
                      <Status value={j.priority} />
                    </span>
                    <span className="text-xs text-slate-500">
                      {j.account_name} · {j.scheduled_date ? fmtDate(j.scheduled_date) : 'Not scheduled'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card title="Team today" subtitle={`${lists.team.present} of ${lists.team.headcount} marked present`} actions={<Badge tone="brand">HR</Badge>} scroll>
          <Progress value={(lists.team.present / Math.max(lists.team.headcount, 1)) * 100} tone="green" />
          <p className="mt-4 mb-1.5 text-xs font-semibold text-slate-500 uppercase">On leave ({lists.team.onLeave.length})</p>
          {lists.team.onLeave.length === 0 && <p className="text-sm text-slate-500">Nobody</p>}
          <ul className="space-y-1.5">
            {lists.team.onLeave.map((p: Row) => (
              <li key={p.id} className="flex items-center gap-2 text-sm">
                <Avatar name={p.name} size="sm" /> {p.name}
                <span className="ml-auto text-xs text-amber-700">
                  {p.type} · till {fmtDay(p.to_date)}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 mb-1.5 text-xs font-semibold text-slate-500 uppercase">On site ({lists.team.onSite.length})</p>
          {lists.team.onSite.length === 0 && <p className="text-sm text-slate-500">Nobody</p>}
          <ul className="space-y-1.5">
            {lists.team.onSite.map((p: Row) => (
              <li key={p.id} className="flex items-center gap-2 text-sm">
                <Avatar name={p.name} size="sm" /> {p.name}
                <span className="ml-auto inline-flex items-center gap-1 text-xs text-slate-500">
                  <MapPin className="size-3" /> {p.location}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        {myPerformance && myPerformance.target > 0 && (
          <Card title="My target" subtitle={`FY ${fy}`} actions={<Trophy className="size-4 text-amber-500" />} scroll>
            <p className="font-display text-[32px] leading-none font-extrabold tracking-tight text-slate-900 tabular-nums">{compactInr(myPerformance.achieved)}</p>
            <p className="text-sm text-slate-500">of {compactInr(myPerformance.target)} target</p>
            <Progress className="mt-3" value={myPerformance.percent ?? 0} tone={(myPerformance.percent ?? 0) >= meta.policy.incentiveThresholdPercent ? 'green' : 'brand'} />
            <p className="mt-2 text-xs text-slate-500">
              {num(myPerformance.percent)}% achieved · incentive starts at {meta.policy.incentiveThresholdPercent}%
            </p>
            <p className="mt-4 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              <AwardIcon className="size-4" /> Incentive earned so far: <b>{compactInr(myPerformance.incentive)}</b>
            </p>
          </Card>
        )}

        {lists.leaderboard && (
          <Card title="Sales leaderboard" subtitle="Targets from HR, achievement from orders" actions={<Link to="/hr/incentives" className="text-xs font-medium text-brand-600 hover:underline">Details</Link>} scroll>
            <ul className="space-y-3">
              {lists.leaderboard.map((p: Row, i: number) => (
                <li key={p.employee_id} className="flex items-center gap-3">
                  <span className="w-4 text-center text-xs font-semibold text-slate-500">{i + 1}</span>
                  <Avatar name={p.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-2 text-sm">
                      <Link to={`/hr/employees/${p.employee_id}`} className="truncate hover:text-brand-600">
                        {p.name}
                      </Link>
                      <span className="shrink-0 text-xs text-slate-500">{compactInr(p.achieved)}</span>
                    </div>
                    <Progress value={p.percent ?? 0} tone={(p.percent ?? 0) >= meta.policy.incentiveThresholdPercent ? 'green' : 'brand'} className="mt-1 h-1.5" />
                  </div>
                  <span className="w-11 text-right text-xs font-medium text-slate-700">{Math.round(p.percent ?? 0)}%</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {charts.categories && (
          <Card title="Sales by product line" subtitle={`FY ${fy}`} scroll>
            <Donut data={charts.categories.map((c: Row) => ({ label: c.category, value: c.value }))} />
          </Card>
        )}
        {charts.segments && (
          <Card title="Sales by customer segment" subtitle={`FY ${fy}`} scroll>
            <RankBars data={charts.segments.map((s: Row) => ({ label: s.segment, value: s.value }))} colour="#2f47c6" />
          </Card>
        )}
        {charts.leadSources && (
          <Card title="Where enquiries come from" scroll>
            <RankBars data={charts.leadSources.map((s: Row) => ({ label: s.source, value: s.count }))} format={(v) => String(v)} colour="#4863df" />
          </Card>
        )}
        {can('orders') && !charts.pipeline && !charts.monthlySales && (
          <Card title="Orders">
            <Link to="/orders" className="inline-flex items-center gap-2 text-brand-600">
              <Truck className="size-4" /> View orders
            </Link>
          </Card>
        )}
      </div>

      <Modal open={completing !== null} onClose={() => setCompleting(null)} title="Complete follow-up" subtitle={completing?.subject}>
        {completing && <CompleteActivityForm activity={completing} onClose={() => setCompleting(null)} />}
      </Modal>
    </>
  );
}
