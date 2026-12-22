import { useMemo } from 'react';
import { Link } from 'react-router';
import { Download, Trophy, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { download } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { compactInr } from '../../lib/format';
import { useGet, useMeta } from '../../lib/query';
import type { Row } from '../../lib/types';
import { useUrlState } from '../../components/list';
import { Avatar, Badge, Button, Card, Empty, ErrorNote, Loading, PageHeader, Progress, Stat } from '../../components/ui';
import { IndianRupee } from 'lucide-react';

interface IncentiveData {
  fy: string;
  items: Row[];
  policy: { incentiveThresholdPercent: number };
}

const fyList = (current: string) => {
  const start = Number(current.slice(0, 4)) || new Date().getFullYear();
  return Array.from({ length: 5 }, (_, i) => {
    const y = start - i;
    return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  });
};

export function Incentives() {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const fy = url.get('fy') || meta?.fy || '';
  const query = useGet<IncentiveData>(fy ? '/incentives' : null, { fy });
  const items = query.data?.items ?? [];
  const threshold = query.data?.policy.incentiveThresholdPercent ?? meta?.policy.incentiveThresholdPercent ?? 60;
  const totals = useMemo(() => ({
    achieved: items.reduce((s, i) => s + Number(i.achieved || 0), 0),
    incentive: items.reduce((s, i) => s + Number(i.incentive || 0), 0),
    target: items.reduce((s, i) => s + Number(i.target || 0), 0),
    eligible: items.filter((i) => (i.percent ?? 0) >= threshold).length,
  }), [items, threshold]);

  if (!meta) return <Loading />;
  if (query.isError) return <ErrorNote error={query.error} />;
  return (
    <>
      <PageHeader
        title="Targets & Incentives"
        subtitle={`Achievement is ex-GST order value booked in ${fy}. Incentive = achieved × incentive % once achievement crosses ${threshold}%.`}
        actions={
          <>
            <select className="input w-auto" aria-label="Financial year" value={fy} onChange={(e) => url.set({ fy: e.target.value })}>
              {fyList(meta.fy).map((value) => <option key={value} value={value}>FY {value}</option>)}
            </select>
            {can('incentives', 'r') && (
              <Button icon={Download} onClick={() => download(`/incentives/export.csv?fy=${fy}`, `incentives-${fy}.csv`).catch((e) => toast.error(e.message))}>Export for payroll</Button>
            )}
          </>
        }
      />

      <div className="mb-4 grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Trophy} tone="amber" label="Total incentive payable" value={compactInr(totals.incentive)} sub={`FY ${fy}`} />
        <Stat icon={IndianRupee} tone="green" label="Total achieved (ex-GST)" value={compactInr(totals.achieved)} sub={`Against ${compactInr(totals.target)} combined target`} />
        <Stat icon={Wallet} label="People above threshold" value={totals.eligible} sub={`Threshold ${threshold}% of target`} tone="violet" />
        <Stat icon={Download} label="Payroll sheet" value="CSV" sub="Targets, achievement, incentive, approved expenses" />
      </div>

      <Card title={`Sales performance — FY ${fy}`} scroll className="min-h-0 flex-1 overflow-hidden" subtitle={can('incentives', 'r') ? 'Targets come from HR employee records; achievement from orders automatically.' : 'You are seeing your own statement.'} flush>
        {!query.data ? <Loading /> : items.length === 0 ? <Empty icon={Trophy} title="No targets set for this year" hint="HR can set annual targets on each employee record (Team → edit)." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
                <tr><th className="th">Employee</th><th className="th">Target</th><th className="th">Achieved</th><th className="th w-52">Progress</th><th className="th">Incentive %</th><th className="th">Incentive payable</th><th className="th">Approved expenses</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60">
                {items.map((r) => {
                  const pct = r.percent ?? 0;
                  const eligible = pct >= threshold && Number(r.target) > 0;
                  return (
                    <tr key={r.employee_id} className={r.employee_id === user.employeeId ? 'bg-brand-50/50' : ''}>
                      <td className="td">
                        <span className="flex items-center gap-2.5">
                          <Avatar name={r.name} size="sm" />
                          <span>
                            <Link className="font-medium text-slate-900 hover:text-brand-600" to={`/hr/employees/${r.employee_id}`}>
                              {r.name}{r.employee_id === user.employeeId && <Badge tone="brand" className="ml-2">You</Badge>}
                            </Link>
                            <span className="block text-xs text-slate-500">{r.emp_code} · {r.department}</span>
                          </span>
                        </span>
                      </td>
                      <td className="td whitespace-nowrap">{r.target ? compactInr(r.target) : '—'}</td>
                      <td className="td whitespace-nowrap font-medium">{compactInr(r.achieved)}<span className="block text-xs font-normal text-slate-500">{r.orders} order(s)</span></td>
                      <td className="td">
                        <div className="flex items-center gap-2">
                          <Progress value={pct} tone={eligible ? 'green' : 'brand'} className="flex-1" />
                          <span className="w-12 text-right text-xs font-semibold text-slate-700">{Math.round(pct)}%</span>
                        </div>
                        {!eligible && Number(r.target) > 0 && <span className="mt-0.5 block text-[11px] text-slate-500">{threshold - pct > 0 ? `${Math.round(threshold - pct)}% to threshold` : ''}</span>}
                      </td>
                      <td className="td">{r.incentive_percent ? `${r.incentive_percent}%` : '—'}</td>
                      <td className="td whitespace-nowrap">
                        {eligible ? <span className="font-semibold text-emerald-700">{compactInr(r.incentive)}</span> : <span className="text-slate-500">—</span>}
                      </td>
                      <td className="td whitespace-nowrap">
                        {r.reimbursable ? <Link className="text-brand-600 hover:underline" to={`/hr/expenses?employee_id=${r.employee_id}`}>{compactInr(r.reimbursable)}</Link> : <span className="text-slate-500">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">Achievement counts non-cancelled orders of the financial year at ex-GST value in INR (export orders converted at the quotation exchange rate). Set targets in Team → Edit employee.</p>
    </>
  );
}
