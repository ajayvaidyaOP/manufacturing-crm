const inrFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export const inr = (n: number | null | undefined) => (n === null || n === undefined ? '—' : inrFormat.format(n));

/** Indian short form: ₹2.6 Cr, ₹5.9 L — easier to scan on dashboards. */
export function compactInr(n: number | null | undefined) {
  if (n === null || n === undefined) return '—';
  const abs = Math.abs(n);
  const trim = (v: number) => v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2).replace(/\.0+$|(\.\d*[1-9])0+$/, '$1');
  if (abs >= 1e7) return `₹${trim(n / 1e7)} Cr`;
  if (abs >= 1e5) return `₹${trim(n / 1e5)} L`;
  return inr(n);
}

export function money(n: number | null | undefined, currency = 'INR') {
  if (n === null || n === undefined) return '—';
  if (currency === 'INR') return new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
}

export const num = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('en-IN'));

const parse = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d);

export const fmtDate = (d: string | null | undefined) =>
  d ? parse(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const fmtDay = (d: string | null | undefined) =>
  d ? parse(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—';

export const fmtDateTime = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export const fmtMonth = (month: string) =>
  parse(`${month}-01`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

export function relDays(days: number | null | undefined) {
  if (days === null || days === undefined) return '—';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

export const daysFrom = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);

export const titleCase = (s: string | null | undefined) =>
  s ? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—';

export const initials = (name: string | null | undefined) =>
  (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');

export const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}`;
