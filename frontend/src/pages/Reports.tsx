import { Link } from 'react-router';
import { Download, HandCoins, TrendingDown, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { download } from '../lib/api';
import { useSession } from '../lib/auth';
import { compactInr, fmtDate, num } from '../lib/format';
import { useGet, useMeta } from '../lib/query';
import type { Row } from '../lib/types';
import { Donut, MonthlySalesChart, RankBars } from '../components/charts';
import { useUrlState } from '../components/list';
import { Avatar, Badge, Button, Card, Empty, ErrorNote, Loading, PageHeader, Progress, Stat } from '../components/ui';
import { IndianRupee, FileSpreadsheet } from 'lucide-react';

interface ReportsData {
  fy: string;
  monthly: { month: string; value: number; orders: number }[];
  categories: { category: string; value: number }[];
  segments: { segment: string; value: number }[];
  topAccounts: Row[];
  salespeople: Row[];
  tenders: { total: number; won: number; lost: number; won_value: number; winRate: number | null };
  leadSources: Row[];
  lostReasons: Row[];
  receivables: { buckets: { label: string; value: number }[]; items: Row[] };
}

const EXPORTS = [
  { entity: 'accounts', label: 'Customers' },
  { entity: 'leads', label: 'Leads' },
  { entity: 'opportunities', label: 'Deals' },
  { entity: 'tenders', label: 'Tenders' },
  { entity: 'quotations', label: 'Quotations' },
  { entity: 'orders', label: 'Orders & payments' },
  { entity: 'welds', label: 'Weld register' },
];

const fyList = (current: string) => {
  const start = Number(current.slice(0, 4)) || new Date().getFullYear();
  return Array.from({ length: 5 }, (_, i) => {
    const y = start - i;
    return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  });
};

export function Reports() {
  const meta = useMeta().data;
  const url = useUrlState();
  const fy = url.get('fy') || meta?.fy || '';
  const query = useGet<ReportsData>(fy ? '/reports' : null, { fy });
  const { can } = useSession();
  if (!meta) return <Loading />;
  if (query.isError) return <ErrorNote error={query.error} />;
  const d = query.data;
  const totalSales = d?.monthly.reduce((s, m) => s + Number(m.value), 0) ?? 0;
  const receivableTotal = d?.receivables.buckets.reduce((s, b) => s + Number(b.value), 0) ?? 0;

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle={`Financial year ${fy} — sales, receivables ageing, tender outcomes and what is working.`}
        actions={
          <>
            <select className="input w-auto" aria-label="Financial year" value={fy} onChange={(e) => url.set({ fy: e.target.value })}>
              {fyList(meta.fy).map((value) => <option key={value} value={value}>FY {value}</option>)}
            </select>
            <div className="relative group">
              <Button icon={FileSpreadsheet}>Export CSV</Button>
              <div className="absolute right-0 z-20 mt-1 hidden w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl group-hover:block">
                {EXPORTS.map((x) => (
                  <button key={x.entity} type="button" className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50" onClick={() => download(`/exports/${x.entity}.csv`, `${x.entity}.csv`).catch((e) => toast.error(e.message))}>
                    <Download className="size-3.5 text-slate-500" /> {x.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        }
      />

      {!d ? <Loading /> : (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat icon={IndianRupee} tone="green" label={`Sales booked FY ${fy}`} value={compactInr(totalSales)} sub={`${d.monthly.reduce((s, m) => s + Number(m.orders), 0)} orders (ex-GST)`} />
            <Stat icon={HandCoins} tone="amber" label="Receivables outstanding" value={compactInr(receivableTotal)} sub="All open balances, INR" to="/orders?tab=due" />
            <Stat icon={Trophy} tone="violet" label="Tender win rate" value={d.tenders.winRate !== null && d.tenders.winRate !== undefined ? `${d.tenders.winRate}%` : '—'} sub={`${d.tenders.won} won of ${d.tenders.won + d.tenders.lost} decided · ${compactInr(d.tenders.won_value)} won`} to="/tenders?tab=awarded" />
            <Stat icon={TrendingDown} tone="red" label="Lost deal value" value={compactInr(d.lostReasons.reduce((s, r) => s + Number(r.value || 0), 0))} sub={`${d.lostReasons.reduce((s, r) => s + Number(r.count || 0), 0)} deals lost`} to="/pipeline" />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Card title="Monthly sales" subtitle="Order value booked per month (ex-GST, INR)" className="xl:col-span-2">
              <MonthlySalesChart data={d.monthly} height={200} />
            </Card>
            <Card title="Receivables ageing" subtitle="By days since order / dispatch">
              <RankBars data={d.receivables.buckets} colour="#d97706" />
              <p className="mt-3 text-xs text-slate-500">Buckets use order date, or dispatch date once shipped. Chase 90+ first.</p>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <Card title="Sales by product line"><Donut data={d.categories.map((c) => ({ label: c.category, value: c.value }))} /></Card>
            <Card title="Sales by customer segment"><RankBars data={d.segments.map((s) => ({ label: s.segment, value: s.value }))} colour="#e31b23" /></Card>
            <Card title="Where enquiries come from" subtitle="Leads and conversion by source">
              {d.leadSources.length === 0 ? <Empty title="No leads yet" /> : (
                <ul className="space-y-3">
                  {d.leadSources.map((s) => (
                    <li key={s.source}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate text-slate-700">{s.source}</span>
                        <span className="shrink-0 text-xs text-slate-500">{num(s.converted)} converted of {num(s.leads)} · <b className="text-slate-800">{s.conversion ?? 0}%</b></span>
                      </div>
                      <Progress value={Number(s.conversion || 0)} tone="brand" className="mt-1 h-1.5" />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Top customers" subtitle={`FY ${fy}`} flush>
              {d.topAccounts.length === 0 ? <Empty title="No orders yet" /> : (
                <ul className="divide-y divide-slate-200/60">
                  {d.topAccounts.map((a, i) => (
                    <li key={a.id}>
                      <Link to={`/accounts/${a.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                        <span className="w-5 shrink-0 text-center text-xs font-bold text-slate-500">{i + 1}</span>
                        <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-800">{a.name}</span><span className="block text-xs text-slate-500">{a.type} · {a.orders} order(s)</span></span>
                        <span className="shrink-0 font-medium">{compactInr(a.value)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Oldest receivables" flush actions={<Link to="/orders?tab=due" className="text-xs font-medium text-brand-600 hover:underline">All dues</Link>}>
              {d.receivables.items.length === 0 ? <Empty title="Nothing outstanding 🎉" /> : (
                <ul className="divide-y divide-slate-200/60">
                  {d.receivables.items.slice(0, 8).map((r) => (
                    <li key={r.id}>
                      <Link to={`/orders/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                        <Badge tone={r.days > 90 ? 'red' : r.days > 60 ? 'amber' : 'slate'}>{r.days}d</Badge>
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-800">{r.order_no} · {r.account_name}</span><span className="block text-xs text-slate-500">Since {fmtDate(r.since)}</span></span>
                        <span className="shrink-0 font-medium">{compactInr(r.balance)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Sales team performance" subtitle={`FY ${fy} · targets from HR`} flush>
              {d.salespeople.length === 0 ? <Empty icon={Trophy} title="No sales targets yet" /> : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase"><tr><th className="th">Person</th><th className="th">Target</th><th className="th">Achieved</th><th className="th w-40">%</th><th className="th">Incentive</th></tr></thead>
                    <tbody className="divide-y divide-slate-200/60">
                      {d.salespeople.map((p) => (
                        <tr key={p.employee_id}>
                          <td className="td"><span className="flex items-center gap-2"><Avatar name={p.name} size="sm" /><Link className="font-medium hover:text-brand-600" to={`/hr/employees/${p.employee_id}`}>{p.name}</Link></span></td>
                          <td className="td whitespace-nowrap">{p.target ? compactInr(p.target) : '—'}</td>
                          <td className="td whitespace-nowrap font-medium">{compactInr(p.achieved)}</td>
                          <td className="td"><span className="flex items-center gap-2"><Progress value={p.percent ?? 0} tone={(p.percent ?? 0) >= 60 ? 'green' : 'brand'} className="flex-1" /><span className="text-xs">{Math.round(p.percent ?? 0)}%</span></span></td>
                          <td className="td whitespace-nowrap">{p.incentive ? compactInr(p.incentive) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card title="Why deals are lost" flush>
              {d.lostReasons.length === 0 ? <Empty icon={TrendingDown} title="No lost deals recorded" /> : (
                <ul className="divide-y divide-slate-200/60">
                  {d.lostReasons.map((r, i) => (
                    <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0 flex-1 truncate text-slate-700">{r.reason}</span>
                      <span className="text-xs text-slate-500">{num(r.count)} deal(s)</span>
                      <span className="font-medium">{compactInr(r.value)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="border-t border-slate-200/70 px-4 py-2.5 text-xs text-slate-500">Tenders this year: {d.tenders.total} total · {d.tenders.won} won · {d.tenders.lost} lost{can('tenders') && <> · <Link className="text-brand-600 hover:underline" to="/tenders">open tender register</Link></>}</p>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
