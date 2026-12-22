// Public enquiry wizard for the company website (mirrors its "You Are A" flow).
// Embed with <iframe src="https://crm.example.com/enquiry?embed=1">; submissions land as leads.
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, Building, CircleCheck, Factory, HardHat, Send } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useGet } from '../lib/query';
import { Field } from '../components/form';
import { Button, cx, Loading } from '../components/ui';
import type { PublicConfig } from './Login';

const TYPE_ICONS: Record<string, typeof Factory> = { Contractor: HardHat, Trader: Building, Manufacturer: Factory };
const STEPS = ['You are a', 'You need', 'Your details'];

export function Enquiry() {
  const embedded = useSearchParams()[0].get('embed') === '1';
  const config = useGet<PublicConfig>('/public/config').data;
  const [step, setStep] = useState(0);
  const [type, setType] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [form, setForm] = useState({ contact_name: '', company_name: '', email: '', phone: '', city: '', message: '', website_url: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState('');

  if (!config) return <Loading />;

  const toggle = (value: string) => setInterests((list) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]));
  const input = (name: keyof typeof form, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className={cx('input', errors[name] && 'input-error')} value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} {...props} />
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api<{ reference: string }>('/public/enquiry', { method: 'POST', body: { company_type: type, interests, ...form } });
      setReference(result.reference);
    } catch (err) {
      setErrors(err instanceof ApiError ? err.details : {});
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const reset = () => {
    setReference('');
    setStep(0);
    setType('');
    setInterests([]);
    setForm({ contact_name: '', company_name: '', email: '', phone: '', city: '', message: '', website_url: '' });
  };

  return (
    <div className={cx(!embedded && 'min-h-dvh bg-linear-to-b from-brand-50 to-slate-50')}>
      {!embedded && (
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
            <span className="flex items-center gap-2.5">
              <span className="grid size-10 place-items-center rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
                <img src="/brand/mark.svg" alt="" className="w-7" />
              </span>
              <span className="font-display text-lg font-extrabold tracking-tight text-slate-900">{config.company.name}</span>
            </span>
            <Link to="/" className="text-sm font-semibold text-brand-700 hover:underline">
              Staff sign in
            </Link>
          </div>
        </header>
      )}
      <main className={cx('mx-auto max-w-3xl px-4', embedded ? 'py-3' : 'py-10')}>
        {!embedded && (
          <div className="mb-6 text-center">
            <h1 className="font-display text-[32px] leading-tight font-extrabold tracking-tight text-slate-900">Tell us what you need</h1>
            <span className="rule-accent mx-auto" />
            <p className="mt-3 text-[15px] text-slate-600">Our team will call you back on the next working day.</p>
          </div>
        )}

        <div className="card p-6 shadow-md sm:p-8">
          {reference ? (
            <div className="py-8 text-center">
              <CircleCheck className="mx-auto size-14 text-emerald-500" />
              <h2 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-slate-900">Thank you, {form.contact_name.split(' ')[0]}!</h2>
              <p className="mt-2 text-slate-600">
                Your enquiry is registered as <b className="text-brand-700">{reference}</b>.
              </p>
              <Button className="mt-6" onClick={reset}>
                Send another enquiry
              </Button>
            </div>
          ) : (
            <form onSubmit={submit}>
              <ol className="mb-6 flex gap-2">
                {STEPS.map((label, i) => (
                  <li key={label} className="flex-1">
                    <span className={cx('block h-1 rounded-full', i <= step ? 'bg-accent-500' : 'bg-slate-200')} />
                    <span className={cx('mt-1.5 block text-xs font-medium', i === step ? 'text-brand-800' : 'text-slate-500')}>
                      {i + 1}. {label}
                    </span>
                  </li>
                ))}
              </ol>

              {step === 0 && (
                <div className="grid animate-in gap-3 sm:grid-cols-3">
                  {config.enquiry.companyTypes.map((t) => {
                    const Icon = TYPE_ICONS[t] ?? Building;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setType(t);
                          setStep(1);
                        }}
                        className={cx(
                          'group flex flex-col items-center gap-2 rounded-xl border-2 p-6 transition hover:border-brand-600 hover:bg-brand-600 hover:text-white',
                          type === t ? 'border-brand-600 bg-brand-50' : 'border-slate-200',
                        )}
                      >
                        <span className={cx('grid size-13 place-items-center rounded-2xl transition', type === t ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-600 group-hover:bg-white/15 group-hover:text-white')}>
                          <Icon className="size-6" />
                        </span>
                        <span className="font-display text-lg font-bold tracking-tight">{t}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {step === 1 && (
                <div className="animate-in space-y-5">
                  {[
                    ['Services', config.enquiry.services],
                    ['Products', config.enquiry.products],
                  ].map(([label, options]) => (
                    <div key={label as string}>
                      <p className="mb-2.5 font-display text-base font-bold tracking-tight text-slate-900">{label as string}</p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(options as string[]).map((option) => (
                          <label
                            key={option}
                            className={cx(
                              'flex cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2.5 text-sm font-medium transition',
                              interests.includes(option) ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-slate-200 hover:border-brand-300',
                            )}
                          >
                            <input type="checkbox" className="size-4 accent-brand-600" checked={interests.includes(option)} onChange={() => toggle(option)} />
                            {option}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div className="flex justify-between">
                    <Button icon={ArrowLeft} onClick={() => setStep(0)}>
                      Back
                    </Button>
                    <Button variant="primary" disabled={!interests.length} onClick={() => setStep(2)}>
                      Continue <ArrowRight className="size-4" />
                    </Button>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="animate-in">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Your name" required error={errors.contact_name}>
                      {input('contact_name', { required: true, autoComplete: 'name' })}
                    </Field>
                    <Field label="Company" error={errors.company_name}>
                      {input('company_name', { autoComplete: 'organization' })}
                    </Field>
                    <Field label="Email" required error={errors.email}>
                      {input('email', { type: 'email', required: true, autoComplete: 'email' })}
                    </Field>
                    <Field label="Phone / WhatsApp" required error={errors.phone}>
                      {input('phone', { type: 'tel', required: true, autoComplete: 'tel', placeholder: '+91 …' })}
                    </Field>
                    <Field label="City" error={errors.city}>
                      {input('city', { autoComplete: 'address-level2' })}
                    </Field>
                    <Field label="Requirement (rail section, quantity, site…)" className="sm:col-span-2" error={errors.message}>
                      <textarea className="input" rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
                    </Field>
                    {/* Honeypot for bots; real visitors never see it. */}
                    <input type="text" name="website_url" tabIndex={-1} autoComplete="off" className="hidden" value={form.website_url} onChange={(e) => setForm({ ...form, website_url: e.target.value })} />
                  </div>
                  {error && <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">{error}</p>}
                  <div className="mt-5 flex justify-between">
                    <Button icon={ArrowLeft} onClick={() => setStep(1)}>
                      Back
                    </Button>
                    <Button type="submit" variant="accent" icon={Send} loading={busy}>
                      Send enquiry
                    </Button>
                  </div>
                </div>
              )}
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
