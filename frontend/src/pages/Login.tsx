import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ArrowRight, BadgeCheck, Eye, EyeOff, Factory, Flame, Gavel, UsersRound } from 'lucide-react';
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

const HIGHLIGHTS = [
  { icon: Gavel, text: 'Leads, deals, quotations and orders in one pipeline' },
  { icon: Flame, text: 'Production, quality checks and dispatch \u2014 fully traceable' },
  { icon: Factory, text: 'Service jobs and maintenance visits, assigned by skill' },
  { icon: UsersRound, text: 'HR built in: attendance, leave, certificates, incentives' },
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
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-linear-to-br from-[#1b2a6b] via-brand-950 to-[#070d24] p-12 text-white lg:flex lg:flex-col">
        <div className="rail-pattern absolute inset-0 opacity-70" />
        <div className="absolute -top-32 -right-32 size-96 rounded-full bg-accent-500/15 blur-3xl" />
        <div className="absolute -bottom-40 -left-24 size-96 rounded-full bg-brand-500/15 blur-3xl" />
        <div className="relative">
          <Brand dark name={config?.company.name} />
        </div>
        <div className="relative my-auto max-w-lg">
          <p className="font-display text-lg text-brand-200">{config?.company.name ?? 'Your Company'}</p>
          {config?.company.tagline ? <p className="mt-1 text-sm text-brand-300">{config.company.tagline}</p> : null}
          <h1 className="mt-3 font-display text-6xl leading-[1.05] font-extrabold tracking-tight">
            All your sales,
            <br />
            <span className="text-accent-500">service &amp; HR</span>
            <br />
            in one place
          </h1>
          <ul className="mt-10 space-y-3">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-brand-100">
                <span className="grid size-9 place-items-center rounded-lg bg-white/10">
                  <Icon className="size-4.5" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-sm text-brand-200">
          <BadgeCheck className="size-4 text-accent-500" /> GST invoicing · Reports · Audit trail — ready for your business
        </p>
      </section>

      <section className="flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center gap-3 lg:hidden">
            <img src="/brand/mark.svg" alt="" className="w-16" />
            <p className="font-display text-lg font-semibold text-brand-950">{config?.company.name ?? 'CRM'}</p>
          </div>
          <h2 className="font-display text-[28px] leading-tight font-extrabold tracking-tight text-slate-900">Sign in to your CRM</h2>
          <span className="rule-accent" />
          <form onSubmit={submit} className="mt-6 space-y-3">
            <Field label="Work email">
              <input className="input" type="email" name="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password">
              <div className="relative">
                <input
                  className="input pr-11"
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
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 transition hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
                </button>
              </div>
            </Field>
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <Button type="submit" variant="primary" className="w-full py-2.5" loading={busy === 'form'}>
              Sign in <ArrowRight className="size-4" />
            </Button>
          </form>

          {config?.demoMode && (
            <div className="mt-8">
              <div className="flex items-center gap-3 text-xs font-medium text-slate-400">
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
                      'flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left shadow-xs transition hover:-translate-y-px hover:border-brand-300 hover:shadow-md disabled:opacity-60',
                      i === 0 && 'col-span-2',
                      busy === account.email && 'border-brand-500 ring-2 ring-brand-500/30',
                    )}
                  >
                    <Avatar name={account.name} />
                    <span className="min-w-0 leading-tight">
                      <span className="block truncate text-[13px] font-medium text-slate-800">{account.roleName}</span>
                      <span className="block truncate text-[11px] text-slate-500">{account.name}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="mt-8 text-center text-sm text-slate-500">
            Customer?{' '}
            <Link to="/enquiry" className="font-medium text-brand-600 hover:underline">
              Send us an enquiry
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
