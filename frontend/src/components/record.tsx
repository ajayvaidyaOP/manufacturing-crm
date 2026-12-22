// Small shared pieces for record drawers.
import { Mail, MessageCircle, Phone } from 'lucide-react';
import { fmtDateTime, waLink } from '../lib/format';
import { useGet } from '../lib/query';
import type { Row } from '../lib/types';
import { cx } from './ui';
import { useUrlState } from './list';

export function ContactActions({ phone, email, size = 'md' }: { phone?: string | null; email?: string | null; size?: 'sm' | 'md' }) {
  const cls = cx(
    'inline-flex items-center gap-1.5 rounded-[10px] border border-slate-300 bg-white font-semibold text-slate-700 shadow-xs transition hover:border-brand-400 hover:text-brand-700',
    size === 'sm' ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm',
  );
  if (!phone && !email) return null;
  return (
    <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
      {phone && (
        <>
          <a className={cls} href={`tel:${phone.replace(/\s/g, '')}`}>
            <Phone className="size-3.5" /> Call
          </a>
          <a className={cls} href={waLink(phone)} target="_blank" rel="noreferrer">
            <MessageCircle className="size-3.5 text-emerald-600" /> WhatsApp
          </a>
        </>
      )}
      {email && (
        <a className={cls} href={`mailto:${email}`}>
          <Mail className="size-3.5" /> Email
        </a>
      )}
    </div>
  );
}

export const OwnerToggle = ({ label = 'Mine only' }: { label?: string }) => {
  const url = useUrlState();
  return (
    <label className="flex items-center gap-2 rounded-[10px] border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-xs">
      <input type="checkbox" className="accent-brand-600" checked={url.get('mine') === '1'} onChange={(e) => url.set({ mine: e.target.checked ? 1 : null, page: null })} />
      {label}
    </label>
  );
};

export function History({ entity, id }: { entity: string; id: number }) {
  const { data } = useGet<{ items: Row[] }>('/audit', { entity, entity_id: id });
  if (!data?.items.length) return null;
  return (
    <details className="group rounded-lg border border-slate-200">
      <summary className="cursor-pointer px-3.5 py-2.5 text-sm font-semibold text-slate-700 select-none">Change history ({data.items.length})</summary>
      <ul className="space-y-2 border-t border-slate-200/70 px-3 py-2">
        {data.items.map((h) => (
          <li key={h.id} className="text-xs text-slate-600">
            <span className="font-medium text-slate-700">{h.user_name}</span> {h.action}d · {fmtDateTime(h.created_at)}
            {h.summary && <span className="block text-slate-600">{h.summary}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
