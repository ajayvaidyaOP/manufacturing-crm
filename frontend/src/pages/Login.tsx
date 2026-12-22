import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ArrowRight, BadgeCheck, Eye, EyeOff, Factory, Flame, Gavel, ShieldCheck, UsersRound, Wrench } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useGet } from '../lib/query';
import { Field } from '../components/form';
import { Avatar, Button, cx } from '../components/ui';
import { Brand } from '../components/Layout';

export interface PublicConfig {
  company: { name: string; tagline: string; website: string };
  demoMode: boolean;
  demoPassword?: string;
  demoAccounts: { email: string; name: string; role: string; roleName: string }[];
  enquiry: { companyTypes: string[]; services: string[]; products: string[] };
}

const FEATURES = [
  { icon: Gavel, title: 'Leads to orders', text: 'Enquiries, tenders, quotations and payments in one pipeline.' },
  { icon: Flame, title: 'Production & QC', text: 'Batches, welds and inspections — fully traceable.' },
  { icon: Wrench, title: 'Service & AMC', text: 'Jobs, visits and contracts assigned by skill.' },
  { icon: UsersRound, title: 'People & HR', text: 'Attendance, leave, certificates and incentives.' },
];

const TRUST_POINTS = [
  { icon: ShieldCheck, label: 'GST invoicing' },
  { icon: BadgeCheck, label: 'Audit trail ready' },
  { icon: Factory, label: 'Built for manufacturing' },
];

export function Login() {
  const { login, session } = useAuth();
  const config = useGet<PublicConfig>('/public/config').data;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const prefilled = useRef(false);
  // Demo mode: prefill the first demo account so sign-in works with a single
  // tap — no typing for mobile keyboards/autofill to mangle.
  useEffect(() => {
    if (prefilled.current || !config?.demoMode || !config.demoPassword) return;
    prefilled.current = true;
    setEmail((v) => v || config.demoAccounts[0]?.email || 'admin@demo.local');
    setPassword((v) => v || config.demoPassword!);
  }, [config]);

  // Demo mode auto sign-in: open the app and you are already on the dashboard —
  // no typing, no button. Skipped after an explicit logout in this tab so the
  // user can switch roles via the demo buttons below.
  const autoTried = useRef(false);
  useEffect(() => {
    if (autoTried.current || !config?.demoMode || !config.demoPassword || session) return;
    let optedOut = false;
    try { optedOut = Boolean(sessionStorage.getItem('crm-no-autologin')); } catch { optedOut = false; }
    if (optedOut) return;
    autoTried.current = true;
    const first = config.demoAccounts[0];
    if (first) login(first.email, config.demoPassword).catch(() => {});
  }, [config, session, login]);

  async function signIn(address: string, secret: string, key: string) {
    setBusy(key);
    setError('');
    try {
      await login(address.trim(), secret.trim());
    } catch (e) {
      setError((e as Error).message);
      setBusy('');
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    signIn(email, password, 'form');
  };

  return (
    <div className="grid min-h-dvh bg-app lg:grid-cols-[1.08fr_1fr]">
      {/* Brand panel (desktop) */}
      <section className="relative hidden overflow-hidden bg-linear-to-br from-[#1b2a6b] via-brand-950 to-[#070d24] p-12 text-white lg:flex lg:flex-col">
        <div className="rail-pattern absolute inset-0 opacity-70" />
        <div className="absolute -top-32 -right-32 size-96 rounded-full bg-accent-500/15 blur-3xl" />
        <div className="absolute -bottom-40 -left-24 size-96 rounded-full bg-brand-500/15 blur-3xl" />
        <div className="relative">
          <Brand dark name={config?.company.name} />
        </div>
        <div className="relative my-auto max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-brand-100 backdrop-blur">
            <Factory className="size-3.5" /> Manufacturing CRM + HR
          </span>
          <h1 className="mt-6 font-display text-6xl leading-[1.05] font-extrabold tracking-tight">
            All your sales,
            <br />
            <span className="text-accent-500">service &amp; HR</span>
            <br />
            in one place
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-slate-300">
            One workspace for quotations, orders, production, service jobs and your people team — GST-ready and audit-trailed,
            fully branded as your company.
          </p>
          <div className="mt-9 grid max-w-lg grid-cols-2 gap-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm">
                <span className="grid size-10 place-items-center rounded-xl bg-white/10 text-brand-200">
                  <Icon className="size-5" />
                </span>
                <p className="mt-3 font-display text-[15px] font-bold text-white">{title}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-300">{text}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="relative flex flex-wrap gap-2">
          {TRUST_POINTS.map(({ icon: Icon, label }) => (
            <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-brand-100">
              <Icon className="size-3.5" /> {label}
            </span>
          ))}
        </div>
      </section>

      {/* Form side */}
      <section className="flex flex-col">
        {/* Mobile brand band */}
        <div className="relative overflow-hidden bg-linear-to-br from-[#1b2a6b] via-brand-950 to-[#070d24] px-5 pt-10 pb-12 lg:hidden">
          <div className="rail-pattern absolute inset-0 opacity-60" />
          <div className="absolute -top-16 -right-16 size-48 rounded-full bg-accent-500/15 blur-3xl" />
          <div className="relative flex flex-col items-center text-center">
            <Brand dark name={config?.company.name} />
            <h2 className="mt-6 font-display text-2xl leading-snug font-extrabold tracking-tight text-white">
              All your sales, <span className="text-accent-500">service &amp; HR</span>
              <br />
              in one place
            </h2>
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center px-5 py-10">
          <div className="w-full max-w-sm animate-in">
            <h2 className="font-display text-[28px] leading-tight font-extrabold tracking-tight text-slate-900">Sign in to your CRM</h2>
            <p className="mt-2 text-sm text-slate-600">Use your work email, or pick a demo role below.</p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <Field label="Work email">
                <input className="input py-3" type="email" name="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Password">
                <div className="relative">
                  <input
                    className="input py-3 pr-11"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 transition hover:text-slate-700"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
                  </button>
                </div>
              </Field>
              {error && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">{error}</p>
              )}
              <Button type="submit" variant="primary" className="w-full py-3 text-[15px]" loading={busy === 'form'}>
                Sign in <ArrowRight className="size-4" />
              </Button>
            </form>

            {config?.demoMode && (
              <div className="mt-8">
                <div className="flex items-center gap-3 text-xs font-semibold tracking-wider text-slate-500">
                  <span className="h-px flex-1 bg-slate-200" /> DEMO — try any role <span className="h-px flex-1 bg-slate-200" />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {config.demoAccounts.map((account, i) => (
                    <button
                      key={account.email}
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => signIn(account.email, config.demoPassword!, account.email)}
                      className={cx(
                        'flex items-center gap-2.5 rounded-xl border bg-white px-3 py-2.5 text-left shadow-xs transition hover:-translate-y-px hover:border-brand-300 hover:shadow-md disabled:opacity-60',
                        i === 0 ? 'col-span-2 border-brand-200 bg-brand-50/60' : 'border-slate-200',
                        busy === account.email && 'border-brand-500 ring-2 ring-brand-500/30',
                      )}
                    >
                      <Avatar name={account.name} />
                      <span className="min-w-0 leading-tight">
                        <span className="block truncate text-[13px] font-bold text-slate-800">{account.roleName}</span>
                        <span className="block truncate text-[11px] font-medium text-slate-500">{account.name}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="mt-8 text-center text-sm text-slate-600">
              <span className="mb-2 block text-[11px] font-bold tracking-[0.2em] text-slate-500 uppercase">UI v2 · New design</span>
              Customer?{' '}
              <Link to="/enquiry" className="font-semibold text-brand-700 hover:underline">
                Send us an enquiry
              </Link>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
