// Follow-ups attached to any record (lead, deal, tender, job…).
import { useState } from 'react';
import { Check, ListTodo, Mail, MapPin, MessageSquare, MonitorPlay, Phone, Plus, StickyNote, Users, type LucideIcon } from 'lucide-react';
import { api } from '../lib/api';
import { daysFrom, fmtDate, relDays } from '../lib/format';
import { useAction, useList, useMeta } from '../lib/query';
import { useSession } from '../lib/auth';
import type { Row } from '../lib/types';
import { RecordForm, toOptions } from './form';
import { Button, cx, Empty, Loading } from './ui';

export const ACTIVITY_ICONS: Record<string, LucideIcon> = {
  Call: Phone, Meeting: Users, 'Site Visit': MapPin, Email: Mail, WhatsApp: MessageSquare, Demo: MonitorPlay, Task: ListTodo, Note: StickyNote,
};

export function ActivityItem({ activity, today, onDone, showLink }: { activity: Row; today: string; onDone?: (a: Row) => void; showLink?: React.ReactNode }) {
  const Icon = ACTIVITY_ICONS[activity.type] ?? ListTodo;
  const done = activity.status === 'done';
  const overdue = !done && activity.due_date && activity.due_date < today;
  return (
    <li className="flex gap-3 py-3">
      <span className={cx('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full', done ? 'bg-emerald-50 text-emerald-600' : overdue ? 'bg-red-50 text-accent-500' : 'bg-brand-50 text-brand-600')}>
        {done ? <Check className="size-4" /> : <Icon className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cx('text-sm font-medium', done ? 'text-slate-500' : 'text-slate-800')}>{activity.subject}</p>
        <p className="text-xs text-slate-500">
          {activity.type}
          {activity.due_date && (
            <span className={cx(overdue && 'font-medium text-accent-600')}>
              {' '}
              · {done ? fmtDate(activity.due_date) : relDays(daysFrom(today, activity.due_date))}
              {activity.due_time ? ` ${activity.due_time}` : ''}
            </span>
          )}
          {activity.owner_name && ` · ${activity.owner_name}`}
        </p>
        {showLink}
        {activity.outcome && <p className="mt-1 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600">{activity.outcome}</p>}
      </div>
      {!done && onDone && (
        <Button size="sm" icon={Check} onClick={() => onDone(activity)}>
          Done
        </Button>
      )}
    </li>
  );
}

export function CompleteActivityForm({ activity, onClose }: { activity: Row; onClose: () => void }) {
  const complete = useAction((body: Row) => api(`/activities/${activity.id}/complete`, { method: 'POST', body }), {
    success: 'Follow-up completed',
    onSuccess: onClose,
    silent: true,
  });
  return (
    <RecordForm
      fields={[
        { name: 'outcome', label: 'What happened?', type: 'textarea', full: true, placeholder: 'Spoke with the DEN; they want test reports.' },
        { name: 'next_date', label: 'Next follow-up on', type: 'date' },
        { name: 'next_subject', label: 'Next step', placeholder: 'Send test reports', showIf: (v) => Boolean(v.next_date) },
      ]}
      onSubmit={(v) => complete.mutateAsync(v)}
      onCancel={onClose}
      submitLabel="Mark done"
    />
  );
}

export function ActivityPanel({ type, id }: { type: string; id: number }) {
  const { can } = useSession();
  const meta = useMeta().data;
  const list = useList('/activities', { related_type: type, related_id: id, pageSize: 50, sort: 'created', dir: 'desc' });
  const [adding, setAdding] = useState(false);
  const [completing, setCompleting] = useState<Row | null>(null);
  const create = useAction((body: Row) => api('/activities', { method: 'POST', body: { ...body, related_type: type, related_id: id } }), {
    success: 'Follow-up added',
    onSuccess: () => setAdding(false),
    silent: true,
  });
  if (!meta) return <Loading />;

  return (
    <div>
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-brand-950">Follow-ups &amp; notes</h3>
        {can('activities', 'c') && !adding && (
          <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>
            Add
          </Button>
        )}
      </div>

      {adding && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <RecordForm
            fields={[
              { name: 'type', label: 'Type', type: 'select', options: toOptions(meta.activityTypes), required: true },
              { name: 'subject', label: 'Subject', required: true },
              { name: 'due_date', label: 'Date', type: 'date' },
              { name: 'due_time', label: 'Time', type: 'time' },
              { name: 'notes', label: 'Notes', type: 'textarea', full: true },
            ]}
            initial={{ type: 'Call', due_date: meta.today }}
            onSubmit={(v) => create.mutateAsync(v.type === 'Note' ? { ...v, status: 'done' } : v)}
            onCancel={() => setAdding(false)}
            submitLabel="Add follow-up"
          />
        </div>
      )}

      {completing && (
        <div className="mt-3 rounded-lg border border-brand-200 bg-brand-50/50 p-3">
          <p className="mb-2 text-sm font-medium">{completing.subject}</p>
          <CompleteActivityForm activity={completing} onClose={() => setCompleting(null)} />
        </div>
      )}

      {!list.data ? (
        <Loading />
      ) : list.data.items.length === 0 ? (
        <Empty icon={ListTodo} title="No follow-ups yet" />
      ) : (
        <ul className="mt-1 divide-y divide-slate-200/60">
          {list.data.items.map((a) => (
            <ActivityItem key={a.id} activity={a} today={meta.today} onDone={can('activities', 'u') ? setCompleting : undefined} />
          ))}
        </ul>
      )}
    </div>
  );
}
