import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, LoaderCircle, type LucideIcon } from 'lucide-react';
import { initials, titleCase } from '../lib/format';

export const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

/* ------------------------------ buttons ------------------------------ */

const BUTTON = {
  primary: 'bg-linear-to-b from-brand-500 to-brand-600 text-white shadow-sm hover:from-brand-600 hover:to-brand-700',
  accent: 'bg-linear-to-b from-accent-500 to-accent-600 text-white shadow-sm hover:brightness-105',
  secondary: 'border border-slate-300/80 bg-white text-slate-700 shadow-xs hover:bg-slate-50 hover:border-slate-400',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  danger: 'border border-red-200 bg-white font-semibold text-red-700 shadow-xs hover:bg-red-50',
  success: 'bg-linear-to-b from-emerald-500 to-emerald-600 text-white shadow-sm hover:from-emerald-600 hover:to-emerald-700',
} as const;

export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading,
  className,
  children,
  type = 'button',
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON; size?: 'sm' | 'md'; icon?: LucideIcon; loading?: boolean }) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-[10px] font-semibold whitespace-nowrap transition active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60',
        size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm',
        BUTTON[variant],
        className,
      )}
      {...props}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" /> : Icon && <Icon className={size === 'sm' ? 'size-3.5' : 'size-4'} />}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx('inline-grid size-9 place-items-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900', className)}
      {...props}
    >
      <Icon className="size-4" />
    </button>
  );
}

/* ------------------------------- badges ------------------------------ */

const TONES = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/15',
  brand: 'bg-brand-50 text-brand-700 ring-brand-600/20',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  blue: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = 'slate', dot, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset', TONES[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  new: 'blue', contacted: 'violet', qualified: 'brand', converted: 'green', disqualified: 'slate',
  enquiry: 'slate', technical: 'blue', quotation: 'violet', negotiation: 'amber', won: 'green', lost: 'red',
  identified: 'blue', preparing: 'amber', submitted: 'brand', technical_evaluation: 'violet', financial_opened: 'violet',
  reverse_auction: 'amber', awarded: 'green', cancelled: 'slate',
  draft: 'slate', sent: 'blue', accepted: 'green', rejected: 'red', revised: 'slate',
  pending: 'amber', approved: 'green', paid: 'green', not_required: 'slate',
  confirmed: 'blue', in_production: 'violet', inspection: 'amber', ready: 'brand', dispatched: 'violet', delivered: 'green', closed: 'slate',
  to_pay: 'amber', refund_pending: 'red', refunded: 'green', forfeited: 'red',
  open: 'blue', assigned: 'violet', in_progress: 'amber', on_hold: 'slate', resolved: 'green',
  low: 'slate', medium: 'blue', high: 'amber', critical: 'red',
  passed: 'green', failed: 'red', defective: 'red', in_service: 'green', cut_and_rewelded: 'amber',
  active: 'green', expiring: 'amber', expired: 'red', valid: 'green', on_notice: 'amber', inactive: 'slate',
  present: 'green', site_duty: 'blue', wfh: 'violet', half_day: 'amber', absent: 'red', leave: 'amber',
  hot: 'red', warm: 'amber', cold: 'blue', planned: 'blue', done: 'green',
};

const LABELS: Record<string, string> = {
  emd: 'EMD', wfh: 'Work from home', site_duty: 'Site duty', refund_pending: 'Refund pending', to_pay: 'To pay',
  not_required: 'Not required', in_production: 'In production', reverse_auction: 'Reverse auction',
  technical_evaluation: 'Technical eval.', financial_opened: 'Financial opened', cut_and_rewelded: 'Cut & re-welded',
};

export const statusLabel = (value: string | null | undefined) => (value ? (LABELS[value] ?? titleCase(value)) : '—');

export function Status({ value, label }: { value: string | null | undefined; label?: ReactNode }) {
  if (!value) return <span className="text-slate-500">—</span>;
  return (
    <Badge tone={STATUS_TONES[value] ?? 'slate'} dot>
      {label ?? statusLabel(value)}
    </Badge>
  );
}

/* ------------------------------- layout ------------------------------ */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex shrink-0 flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[26px] leading-tight font-extrabold tracking-tight text-slate-900">{title}</h1>
        <span className="rule-accent" />
        {subtitle && <p className="mt-2 text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className, flush, scroll }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean; scroll?: boolean }) {
  return (
    <section className={cx('card flex min-w-0 flex-col', className)}>
      {(title || actions) && (
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/70 px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-bold tracking-tight text-slate-900">{title}</h3>
            {subtitle && <p className="mt-0.5 truncate text-[13px] text-slate-500">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={cx(flush ? '' : 'p-5', 'min-h-0 flex-1', scroll && 'overflow-y-auto')}>{children}</div>
    </section>
  );
}

const STAT_BARS = {
  brand: 'border-l-brand-500',
  red: 'border-l-accent-500',
  green: 'border-l-emerald-500',
  amber: 'border-l-amber-500',
  violet: 'border-l-violet-500',
  blue: 'border-l-sky-500',
} as const;

const STAT_TONES = {
  brand: 'bg-brand-50 text-brand-600',
  red: 'bg-red-50 text-accent-500',
  green: 'bg-emerald-50 text-emerald-600',
  amber: 'bg-amber-50 text-amber-600',
  violet: 'bg-violet-50 text-violet-600',
  blue: 'bg-sky-50 text-sky-600',
} as const;

export function Stat({ label, value, sub, icon: Icon, tone = 'brand', to }: { label: string; value: ReactNode; sub?: ReactNode; icon: LucideIcon; tone?: keyof typeof STAT_TONES; to?: string }) {
  const body = (
    <div className={cx('card flex h-full items-start gap-3.5 border-l-4 p-5', STAT_BARS[tone], to && 'transition duration-200 hover:-translate-y-0.5 hover:shadow-md')}>
      <span className={cx('grid size-11 shrink-0 place-items-center rounded-xl shadow-xs', STAT_TONES[tone])}>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[13px] font-medium text-slate-500">{label}</p>
        <p className="mt-1 font-display text-[26px] leading-none font-extrabold tracking-tight text-slate-900 tabular-nums">{value}</p>
        {sub && <p className="mt-1.5 truncate text-xs font-medium text-slate-500">{sub}</p>}
      </div>
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

const AVATAR_COLOURS = ['bg-brand-600', 'bg-sky-600', 'bg-emerald-600', 'bg-violet-600', 'bg-amber-600', 'bg-rose-600', 'bg-teal-600'];

export function Avatar({ name, size = 'md' }: { name: string | null | undefined; size?: 'sm' | 'md' | 'lg' }) {
  const hash = [...(name ?? '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return (
    <span
      title={name ?? undefined}
      className={cx(
        'inline-grid shrink-0 place-items-center rounded-full font-bold text-white ring-2 ring-white shadow-sm',
        AVATAR_COLOURS[hash % AVATAR_COLOURS.length],
        size === 'sm' ? 'size-6 text-[10px]' : size === 'lg' ? 'size-14 text-lg' : 'size-8 text-xs',
      )}
    >
      {initials(name)}
    </span>
  );
}

export function Person({ name, sub }: { name: string | null | undefined; sub?: ReactNode }) {
  if (!name) return <span className="text-slate-500">Unassigned</span>;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <Avatar name={name} size="sm" />
      <span>
        <span className="block font-medium text-slate-800">{name}</span>
        {sub && <span className="block text-xs text-slate-500">{sub}</span>}
      </span>
    </span>
  );
}

export function Progress({ value, tone = 'brand', className }: { value: number; tone?: 'brand' | 'green' | 'red' | 'amber'; className?: string }) {
  const colour = { brand: 'bg-linear-to-r from-brand-400 to-brand-600', green: 'bg-linear-to-r from-emerald-400 to-emerald-600', red: 'bg-linear-to-r from-red-400 to-accent-600', amber: 'bg-linear-to-r from-amber-400 to-amber-600' }[tone];
  return (
    <div className={cx('h-2 w-full overflow-hidden rounded-full bg-slate-100', className)}>
      <div className={cx('h-full rounded-full transition-all', colour)} style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }} />
    </div>
  );
}

/* ------------------------------- states ------------------------------ */

export const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <div className="flex items-center justify-center gap-2 py-16 text-slate-500">
    <LoaderCircle className="size-5 animate-spin" /> {label}
  </div>
);

export function Empty({ icon: Icon, title, hint, action }: { icon?: LucideIcon; title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {Icon && (
        <span className="mb-3 grid size-11 place-items-center rounded-full bg-brand-50 text-brand-500">
          <Icon className="size-5" />
        </span>
      )}
      <p className="font-semibold text-slate-800">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-slate-500">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export const ErrorNote = ({ error }: { error: unknown }) => (
  <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error instanceof Error ? error.message : 'Something went wrong'}</div>
);

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-brand-100/80 p-1">
      {tabs.map((tab) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={cx(
              'rounded-full px-3.5 py-1.5 text-[13px] font-semibold whitespace-nowrap transition',
              active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className={cx('ml-1.5 rounded-full px-1.5 text-[11px] font-bold', active ? 'bg-brand-50 text-brand-700' : 'bg-white/80 text-slate-500')}>{tab.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200/70 px-4 py-2.5 text-xs font-medium text-slate-500">
      <span>{total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}` : 'No records'}</span>
      {pages > 1 && (
        <span className="flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} />
          Page {page} of {pages}
          <IconButton icon={ChevronRight} label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)} />
        </span>
      )}
    </div>
  );
}

export function DefList({ items, columns = 2 }: { items: ([string, ReactNode] | false | null | undefined)[]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-3', columns === 2 && 'sm:grid-cols-2', columns === 3 && 'sm:grid-cols-3')}>
      {items.filter(Boolean).map((item) => {
        const [label, value] = item as [string, ReactNode];
        return (
          <div key={label} className="min-w-0">
            <dt className="text-xs font-semibold text-slate-600">{label}</dt>
            <dd className="mt-0.5 break-words text-slate-800">{value === null || value === undefined || value === '' ? '—' : value}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Horizontal step tracker for orders and deals. */
export function Stepper({ steps, current }: { steps: { id: string; label: string }[]; current: string }) {
  const index = steps.findIndex((s) => s.id === current);
  return (
    <ol className="flex w-full overflow-x-auto pb-1">
      {steps.map((step, i) => (
        <li key={step.id} className="flex min-w-24 flex-1 flex-col items-center gap-1.5 text-center">
          <div className="flex w-full items-center">
            <span className={cx('h-0.5 flex-1', i === 0 ? 'bg-transparent' : i <= index ? 'bg-brand-600' : 'bg-slate-200')} />
            <span
              className={cx(
                'grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold',
                i < index ? 'bg-brand-600 text-white' : i === index ? 'bg-accent-500 text-white ring-4 ring-accent-100' : 'bg-slate-200 text-slate-500',
              )}
            >
              {i < index ? '✓' : i + 1}
            </span>
            <span className={cx('h-0.5 flex-1', i === steps.length - 1 ? 'bg-transparent' : i < index ? 'bg-brand-600' : 'bg-slate-200')} />
          </div>
          <span className={cx('px-1 text-xs', i === index ? 'font-semibold text-brand-800' : 'text-slate-500')}>{step.label}</span>
        </li>
      ))}
    </ol>
  );
}
