// Business dates are plain YYYY-MM-DD strings in the company time zone (IST by default),
// so "today" never shifts just because the server runs in UTC.

let zone = 'Asia/Kolkata';
export const setTimeZone = (tz: string) => {
  new Intl.DateTimeFormat('en-CA', { timeZone: tz }); // throws early on a bad zone
  zone = tz;
};

export function today(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function clockTime(now = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
}

const toUtc = (d: string) => new Date(`${d}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fmt(d);
}

export function addMonths(date: string, months: number): string {
  const d = toUtc(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return fmt(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000);
}

export const weekday = (date: string) => toUtc(date).getUTCDay();

/** Next working day after `date`, skipping weekly offs. */
export function nextWorkingDay(date: string, offDays: number[] = [0]): string {
  let d = addDays(date, 1);
  for (let i = 0; i < 7 && offDays.includes(weekday(d)); i++) d = addDays(d, 1);
  return d;
}

export function workingDays(from: string, to: string, offDays: number[] = [0]): number {
  let count = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (!offDays.includes(weekday(d))) count++;
  return count;
}

/** Indian financial year (April–March), e.g. "2026-27". */
export function financialYear(date: string): string {
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function fyRange(fy: string): { start: string; end: string } {
  const start = Number(fy.slice(0, 4));
  return { start: `${start}-04-01`, end: `${start + 1}-03-31` };
}
