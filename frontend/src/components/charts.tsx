import { Bar, BarChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { compactInr, fmtMonth, inr } from '../lib/format';

const PALETTE = ['#2f47c6', '#e31b23', '#4863df', '#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6', '#64748b', '#ec4899'];

const tooltipStyle = { borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12, boxShadow: '0 8px 24px rgb(15 23 42 / 0.1)' };

export function MonthlySalesChart({ data, height = 240 }: { data: { month: string; value: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data.map((d) => ({ ...d, label: fmtMonth(d.month) }))} margin={{ top: 8, right: 4, left: -4, bottom: 0 }}>
        <defs>
          <linearGradient id="salesBar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6d84ec" />
            <stop offset="100%" stopColor="#2f47c6" />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#edf1f7" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
        <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={(v) => compactInr(v)} width={64} />
        <Tooltip cursor={{ fill: '#eef2fe' }} contentStyle={tooltipStyle} formatter={(v) => [inr(Number(v)), 'Sales (ex-GST)']} />
        <Bar dataKey="value" fill="url(#salesBar)" radius={[7, 7, 2, 2]} maxBarSize={38} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Ranked horizontal bars — readable labels beat axis ticks for long category names. */
export function RankBars({ data, format = compactInr, colour = '#2f47c6' }: { data: { label: string; value: number; sub?: string }[]; format?: (v: number) => string; colour?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <p className="py-6 text-center text-sm text-slate-400">No data yet</p>;
  return (
    <ul className="space-y-3">
      {data.map((d) => (
        <li key={d.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-slate-700">
              {d.label}
              {d.sub && <span className="ml-1.5 text-xs text-slate-400">{d.sub}</span>}
            </span>
            <span className="shrink-0 font-medium text-slate-900 tabular-nums">{format(d.value)}</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${(d.value / max) * 100}%`, background: `linear-gradient(90deg, ${colour}b3, ${colour})` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Donut({ data, format = compactInr }: { data: { label: string; value: number }[]; format?: (v: number) => string }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <p className="py-6 text-center text-sm text-slate-400">No data yet</p>;
  const slices = data.map((d, i) => ({ ...d, fill: PALETTE[i % PALETTE.length] }));
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative size-40 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="label" innerRadius={52} outerRadius={76} paddingAngle={2} stroke="none" />
            <Tooltip contentStyle={tooltipStyle} formatter={(v, name) => [format(Number(v)), String(name)]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <span className="font-display text-lg font-extrabold tracking-tight text-slate-900">{format(total)}</span>
          <span className="text-[11px] text-slate-500">total</span>
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-1.5 text-xs">
        {slices.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: s.fill }} />
            <span className="truncate text-slate-600">{s.label}</span>
            <span className="ml-auto shrink-0 font-medium text-slate-800">{Math.round((s.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
