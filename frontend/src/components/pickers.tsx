// The HR ↔ CRM link made visible: who can actually take this job on that date?
import { BadgeCheck, CircleAlert, MapPin } from 'lucide-react';
import { fmtDate } from '../lib/format';
import { useGet } from '../lib/query';
import { Avatar, Badge, cx, Loading } from './ui';

interface Candidate {
  id: number;
  name: string;
  designation: string | null;
  location: string | null;
  open_jobs: number;
  eligible: boolean;
  issues: string[];
  cert_valid_till: string | null;
}

export function CandidatePicker({ type, date, value, onChange }: { type?: string; date?: string; value: number | null; onChange: (id: number | null) => void }) {
  const { data } = useGet<{ date: string; required_cert: string | null; candidates: Candidate[] }>('/tickets/candidates', { type, date });
  if (!data) return <Loading label="Checking who is available…" />;
  return (
    <div>
      <p className="mb-2 text-xs text-slate-500">
        Availability on <b>{fmtDate(data.date)}</b>
        {data.required_cert && (
          <>
            {' '}
            · requires <b>{data.required_cert}</b>
          </>
        )}
        . Checked live against HR leave and certificates.
      </p>
      <ul className="max-h-64 divide-y divide-slate-200/60 overflow-y-auto rounded-lg border border-slate-200">
        {data.candidates.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              disabled={!c.eligible}
              onClick={() => onChange(value === c.id ? null : c.id)}
              className={cx(
                'flex w-full items-center gap-3 px-3 py-2 text-left transition',
                value === c.id ? 'bg-brand-50 ring-2 ring-brand-500 ring-inset' : 'hover:bg-slate-50',
                !c.eligible && 'cursor-not-allowed! opacity-60',
              )}
            >
              <Avatar name={c.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-800">{c.name}</span>
                <span className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                  {c.location && (
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="size-3" />
                      {c.location}
                    </span>
                  )}
                  <span>{c.open_jobs} open job(s)</span>
                  {c.cert_valid_till && (
                    <span className="inline-flex items-center gap-0.5 text-emerald-700">
                      <BadgeCheck className="size-3" />
                      valid till {fmtDate(c.cert_valid_till)}
                    </span>
                  )}
                </span>
                {!c.eligible && (
                  <span className="mt-0.5 flex items-start gap-1 text-xs text-accent-600">
                    <CircleAlert className="mt-0.5 size-3 shrink-0" />
                    {c.issues.join(' · ').replaceAll(c.name, 'Person')}
                  </span>
                )}
              </span>
              {c.eligible ? <Badge tone="green">Available</Badge> : <Badge tone="red">Blocked</Badge>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
