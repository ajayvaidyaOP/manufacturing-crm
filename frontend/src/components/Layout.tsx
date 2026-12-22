import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import {
  BadgeCheck, Bell, Boxes, Building2, CalendarCheck, CalendarDays, ChartColumn, ChevronDown, Contact, FileText, FlaskConical, Flame,
  Gavel, Inbox, KeyRound, LayoutDashboard, ListTodo, LogIn, LogOut, Menu, Search, Settings, ShieldCheck, SquareKanban, Trophy, Truck,
  UsersRound, Wallet, Wrench, X, CircleUser, type LucideIcon,
} from 'lucide-react';
import { useAuth, useSession } from '../lib/auth';
import { api, setToken } from '../lib/api';
import { useAction, useGet, useMeta } from '../lib/query';
import type { Row } from '../lib/types';
import { Modal } from './overlay';
import { RecordForm } from './form';
import { Avatar, Button, cx, IconButton } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  module?: string;
}

const NAV: { group?: string; items: NavItem[] }[] = [
  {
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/activities', label: 'Follow-ups', icon: ListTodo, module: 'activities' },
    ],
  },
  {
    group: 'Sales',
    items: [
      { to: '/leads', label: 'Enquiries & Leads', icon: Inbox, module: 'leads' },
      { to: '/pipeline', label: 'Deal Pipeline', icon: SquareKanban, module: 'opportunities' },
      { to: '/tenders', label: 'Tenders', icon: Gavel, module: 'tenders' },
      { to: '/accounts', label: 'Customers', icon: Building2, module: 'accounts' },
      { to: '/contacts', label: 'Contacts', icon: Contact, module: 'contacts' },
      { to: '/quotations', label: 'Quotations', icon: FileText, module: 'quotations' },
      { to: '/orders', label: 'Orders & Payments', icon: Truck, module: 'orders' },
    ],
  },
  {
    group: 'Operations',
    items: [
      { to: '/products', label: 'Products & Stock', icon: Boxes, module: 'products' },
      { to: '/production', label: 'Production & QC', icon: FlaskConical, module: 'batches' },
      { to: '/welds', label: 'Weld Register', icon: Flame, module: 'welds' },
      { to: '/service', label: 'Service Jobs', icon: Wrench, module: 'tickets' },
      { to: '/amc', label: 'AMC Contracts', icon: ShieldCheck, module: 'amc' },
    ],
  },
  {
    group: 'People (HR)',
    items: [
      { to: '/hr/team', label: 'Team', icon: UsersRound, module: 'employees' },
      { to: '/hr/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/hr/leave', label: 'Leave', icon: CalendarDays },
      { to: '/hr/expenses', label: 'Expenses', icon: Wallet },
      { to: '/hr/incentives', label: 'Targets & Incentives', icon: Trophy },
      { to: '/hr/certifications', label: 'Certifications', icon: BadgeCheck, module: 'certifications' },
    ],
  },
  {
    group: 'Insights',
    items: [
      { to: '/reports', label: 'Reports', icon: ChartColumn, module: 'reports' },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const Brand = ({ dark, name }: { dark?: boolean; name?: string }) => (
  <span className="flex items-center gap-2.5">
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white shadow-md ring-1 ring-white/25">
      <img src="/brand/mark.svg" alt="" className="w-7" />
    </span>
    <span className="min-w-0 leading-tight">
      <span className={cx('block max-w-44 font-display text-base leading-snug font-extrabold tracking-tight line-clamp-2', dark ? 'text-white' : 'text-slate-900')}>{name?.trim() || 'CRM'}</span>
      <span className={cx('block text-[10px] font-bold tracking-[0.24em] uppercase', dark ? 'text-slate-400' : 'text-slate-500')}>CRM · HR</span>
    </span>
  </span>
);

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useSession();
  const { data: meta } = useMeta();
  const companyName = meta?.company?.name;
  useEffect(() => {
    if (companyName) document.title = `${companyName} \u00b7 CRM`;
  }, [companyName]);
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-linear-to-b from-brand-950 via-[#0d1836] to-brand-950 text-slate-200">
      <div className="pointer-events-none absolute -top-24 -right-24 size-56 rounded-full bg-brand-500/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -left-20 size-52 rounded-full bg-accent-500/10 blur-3xl" />
      <div className="relative flex h-[72px] shrink-0 items-center px-5">
        <Link to="/" onClick={onNavigate}>
          <Brand dark name={companyName} />
        </Link>
      </div>
      <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 pb-4">
        {NAV.map((section, i) => {
          const items = section.items.filter((item) => !item.module || can(item.module));
          if (!items.length) return null;
          return (
            <div key={i}>
              {section.group && <p className="px-3 pb-1.5 text-[10.5px] font-bold tracking-[0.18em] text-slate-400/80 uppercase">{section.group}</p>}
              {items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cx(
                      'relative flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] transition',
                      isActive ? 'bg-white/10 font-semibold text-white shadow-sm before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-full before:bg-accent-500' : 'text-slate-300/75 hover:bg-white/5 hover:text-white',
                    )
                  }
                >
                  <Icon className="size-[18px] shrink-0" />
                  {label}
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>
      <div className="relative mx-3 mb-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
        <p className="flex items-center gap-2 text-[11px] leading-relaxed text-slate-300">
          <span className="size-1.5 shrink-0 rounded-full bg-emerald-400" />
          GST invoicing · Reports · Audit trail ready
        </p>
      </div>
    </div>
  );
}

function useClickOutside(onOutside: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handle = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  });
  return ref;
}

function GlobalSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ref = useClickOutside(() => setOpen(false));
  const { data } = useGet<{ groups: { label: string; items: Row[] }[] }>(debounced.length >= 2 ? '/search' : null, { q: debounced });

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 200);
    return () => clearTimeout(timer);
  }, [q]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const go = (link: string) => {
    setOpen(false);
    setQ('');
    input.current?.blur();
    navigate(link);
  };

  return (
    <div ref={ref} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={input}
        className="input rounded-full border-transparent bg-slate-100/80 pl-10 shadow-none focus:bg-white"
        placeholder="Search customers, tenders, orders…"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          const first = data?.groups[0]?.items[0];
          if (e.key === 'Enter' && first) go(first.link);
        }}
      />
      <kbd className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 text-[10px] text-slate-400 max-sm:hidden">Ctrl K</kbd>
      {open && debounced.length >= 2 && data && (
        <div className="absolute top-full right-0 left-0 z-30 mt-1.5 max-h-[70vh] animate-in overflow-y-auto rounded-xl border border-slate-200 bg-white py-2 shadow-xl max-sm:fixed max-sm:top-14 max-sm:right-3 max-sm:left-3">
          {data.groups.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">No results for “{debounced}”</p>}
          {data.groups.map((group) => (
            <div key={group.label}>
              <p className="px-4 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">{group.label}</p>
              {group.items.map((item) => (
                <button key={item.id} type="button" onClick={() => go(item.link)} className="flex w-full items-baseline justify-between gap-3 px-4 py-1.5 text-left hover:bg-brand-50">
                  <span className="truncate text-sm text-slate-800">{item.title}</span>
                  <span className="shrink-0 truncate text-xs text-slate-400">{item.sub}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  const navigate = useNavigate();
  const { data } = useGet<{ items: Row[] }>('/notifications');
  const urgent = data?.items.filter((i) => i.severity !== 'low').length ?? 0;
  const dot = { high: 'bg-accent-500', medium: 'bg-amber-500', low: 'bg-slate-300' } as const;

  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label="Notifications" onClick={() => setOpen(!open)} className="relative grid size-10 place-items-center rounded-full border border-slate-200/80 bg-white text-slate-600 shadow-xs transition hover:bg-slate-50 hover:text-slate-900">
        <Bell className="size-[18px]" />
        {urgent > 0 && (
          <span className="absolute top-0.5 right-0.5 grid min-w-4 place-items-center rounded-full bg-accent-500 px-1 text-[10px] leading-4 font-semibold text-white">{urgent}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-[360px] animate-in overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl max-sm:fixed max-sm:top-14 max-sm:right-3 max-sm:left-3 max-sm:w-auto">
          <p className="border-b border-slate-100 px-4 py-2.5 font-display text-sm font-semibold text-brand-950">Needs your attention</p>
          <ul className="max-h-[65vh] divide-y divide-slate-50 overflow-y-auto">
            {data?.items.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-500">All clear 🎉</li>}
            {data?.items.map((item, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="flex w-full gap-3 px-4 py-2.5 text-left hover:bg-slate-50"
                  onClick={() => {
                    setOpen(false);
                    navigate(item.link);
                  }}
                >
                  <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', dot[item.severity as keyof typeof dot])} />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-slate-800">{item.title}</span>
                    <span className="block truncate text-xs text-slate-500">{item.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Attendance in one click — field staff mark site duty from their phone. */
function CheckIn() {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  const { data } = useGet<{ today: Row | null; on_leave: Row | null }>(user.employeeId ? '/attendance/me' : null);
  const checkIn = useAction((body: Row) => api('/attendance/check-in', { method: 'POST', body }), { success: 'Checked in', onSuccess: () => setOpen(false) });
  const checkOut = useAction(() => api('/attendance/check-out', { method: 'POST' }), { success: 'Checked out' });
  const [location, setLocation] = useState('');
  if (!data) return null;
  if (data.on_leave) return <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 max-sm:hidden">On leave today</span>;
  const record = data.today;
  if (record?.check_out) {
    return (
      <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs text-slate-600 max-md:hidden">
        {record.check_in} – {record.check_out}
      </span>
    );
  }
  if (record?.check_in) {
    return (
      <Button size="sm" variant="secondary" icon={LogOut} onClick={() => checkOut.mutate()} loading={checkOut.isPending}>
        <span className="max-sm:hidden">In {record.check_in} ·</span> Check out
      </Button>
    );
  }
  return (
    <div ref={ref} className="relative">
      <Button size="sm" variant="success" icon={LogIn} onClick={() => setOpen(!open)}>
        Check in
      </Button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-64 animate-in space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
          <input className="input" placeholder="Site / location (optional)" value={location} onChange={(e) => setLocation(e.target.value)} />
          {[
            ['present', 'At office / works'],
            ['site_duty', 'On site duty'],
            ['wfh', 'Work from home'],
          ].map(([status, label]) => (
            <Button key={status} className="w-full" loading={checkIn.isPending && checkIn.variables?.status === status} onClick={() => checkIn.mutate({ status, location })}>
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const change = useAction(
    async (body: Row) => {
      const { token } = await api<{ token: string }>('/auth/password', { method: 'POST', body });
      setToken(token);
    },
    { success: 'Password changed', onSuccess: onClose, silent: true },
  );
  return (
    <Modal open={open} onClose={onClose} title="Change password" size="sm">
      <RecordForm
        fields={[
          { name: 'current', label: 'Current password', type: 'password', required: true, full: true },
          { name: 'next', label: 'New password (8+ characters)', type: 'password', required: true, full: true },
        ]}
        onSubmit={(v) => change.mutateAsync(v)}
        onCancel={onClose}
        submitLabel="Change password"
      />
    </Modal>
  );
}

function UserMenu() {
  const { user } = useSession();
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  const navigate = useNavigate();
  const item = 'flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50';
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-full border border-slate-200/80 bg-white py-1 pr-1 pl-1 shadow-xs transition hover:bg-slate-50 sm:pr-2.5">
        <Avatar name={user.name} />
        <span className="text-left leading-tight max-lg:hidden">
          <span className="block text-[13px] font-semibold text-slate-800">{user.name}</span>
          <span className="block text-[11px] text-slate-500">{user.roleName}</span>
        </span>
        <ChevronDown className="size-4 text-slate-400 max-sm:hidden" />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-60 animate-in overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <p className="font-semibold text-slate-800">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          {user.employeeId && (
            <button type="button" className={item} onClick={() => (setOpen(false), navigate('/hr/employees/me'))}>
              <CircleUser className="size-4" /> My profile
            </button>
          )}
          <button type="button" className={item} onClick={() => (setOpen(false), setPassword(true))}>
            <KeyRound className="size-4" /> Change password
          </button>
          <button type="button" className={item} onClick={() => (navigate('/'), logout())}>
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
      <PasswordModal open={password} onClose={() => setPassword(false)} />
    </div>
  );
}

export function Layout({ children }: { children?: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setMenu(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="min-h-dvh">
      <aside className="no-print fixed inset-y-0 left-0 z-20 w-60 max-lg:hidden">
        <Sidebar />
      </aside>
      {menu && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setMenu(false)} />
          <div className="relative h-full w-64 animate-in">
            <Sidebar onNavigate={() => setMenu(false)} />
            <IconButton icon={X} label="Close menu" onClick={() => setMenu(false)} className="absolute top-4 right-2 text-brand-100 hover:bg-white/10 hover:text-white" />
          </div>
        </div>
      )}
      <div className="lg:pl-60">
        <header className="no-print sticky top-0 z-10 flex h-16 items-center gap-2 border-b border-slate-200/70 bg-white/85 px-3 backdrop-blur-md sm:gap-3 sm:px-5">
          <IconButton icon={Menu} label="Menu" className="shrink-0 lg:hidden" onClick={() => setMenu(true)} />
          <div className="min-w-0 flex-1">
            <GlobalSearch />
          </div>
          <CheckIn />
          <Notifications />
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children ?? <Outlet />}</main>
      </div>
    </div>
  );
}
