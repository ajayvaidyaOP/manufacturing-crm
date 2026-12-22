import { useState } from 'react';
import { Link } from 'react-router';
import { Check, ListTodo, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useSession } from '../lib/auth';
import { daysFrom, relDays } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Row } from '../lib/types';
import { ActivityItem, CompleteActivityForm, ACTIVITY_ICONS } from '../components/activity';
import { idOptions, RecordForm, toOptions } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { Modal } from '../components/overlay';
import { OwnerToggle } from '../components/record';
import { Button, cx, Empty, Loading, PageHeader, Person } from '../components/ui';
import { activityLink } from './Dashboard';

const RELATED_LABELS: Record<string, string> = {
  lead: 'Lead', account: 'Customer', opportunity: 'Deal', tender: 'Tender', quotation: 'Quotation', order: 'Order', ticket: 'Service job', amc: 'AMC',
};

function ActivityModal({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data } = useGet<Row>(id ? `/activities/${id}` : null);
  const meta = useMeta().data;
  const [completing, setCompleting] = useState(false);
  if (id === null) return null;
  const activity = data?.id === id ? data : null;
  const link = activity ? activityLink(activity) : null;
  return (
    <Modal open onClose={onClose} title={activity ? activity.subject : 'Follow-up'} subtitle={activity ? `${activity.type} · ${activity.owner_name ?? ''}` : undefined}>
      {!activity || !meta ? <Loading /> : completing && activity.status !== 'done' ? (
        <CompleteActivityForm activity={activity} onClose={() => { setCompleting(false); onClose(); }} />
      ) : (
        <div className="space-y-4">
          <ul><ActivityItem activity={activity} today={meta.today} /></ul>
          {activity.notes && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-700">{activity.notes}</p>}
          {activity.outcome && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><b>Outcome:</b> {activity.outcome}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {link && <Link to={link} onClick={onClose} className="inline-flex items-center rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Open {RELATED_LABELS[activity.related_type] ?? 'record'} →</Link>}
            {activity.status !== 'done' && <Button variant="primary" icon={Check} onClick={() => setCompleting(true)}>Complete</Button>}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function Activities() {
  const { can } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const employees = useLookup('employees').data;
  const accounts = useLookup('accounts').data;
  const opportunities = useLookup('opportunities').data;
  const create = useAction((body: Row) => api('/activities', { method: 'POST', body }), { success: 'Follow-up added', onSuccess: () => url.set({ new: null }), silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Follow-ups"
        subtitle="Calls, visits, demos and tasks across every lead, deal and job — overdue first."
        actions={can('activities', 'c') && <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>New follow-up</Button>}
      />
      <ResourceList
        path="/activities"
        tabs={[
          { id: 'overdue', label: 'Overdue', params: { when: 'overdue' } },
          { id: 'today', label: 'Today', params: { when: 'today' } },
          { id: 'upcoming', label: 'Upcoming', params: { when: 'upcoming' } },
          { id: 'done', label: 'Done', params: { status: 'done' } },
          { id: 'all', label: 'All' },
        ]}
        filters={[
          { name: 'type', label: 'Type', options: toOptions(meta.activityTypes) },
          { name: 'status', label: 'Status', options: toOptions(['planned', 'done']) },
          { name: 'related_type', label: 'Linked to', options: Object.entries(RELATED_LABELS).map(([value, label]) => ({ value, label })) },
          { name: 'owner_id', label: 'Owner', options: idOptions(employees, (e) => e.name) },
        ]}
        toolbar={<OwnerToggle />}
        searchPlaceholder="Subject, notes…"
        onRowClick={(r) => drawer.open(r.id)}
        empty="Nothing here — enjoy the quiet"
        columns={[
          {
            header: 'Follow-up',
            sort: 'due',
            cell: (r) => {
              const Icon = ACTIVITY_ICONS[r.type] ?? ListTodo;
              return (
                <span className="flex max-w-md items-center gap-3">
                  <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', r.status === 'done' ? 'bg-emerald-50 text-emerald-600' : 'bg-brand-50 text-brand-600')}><Icon className="size-4" /></span>
                  <span className="min-w-0">
                    <span className={cx('block truncate font-medium', r.status === 'done' ? 'text-slate-500' : 'text-slate-900')}>{r.subject}</span>
                    <span className="block truncate text-xs text-slate-500">{r.type}{r.related_label ? ` · ${r.related_label}` : ''}</span>
                  </span>
                </span>
              );
            },
          },
          {
            header: 'Due',
            cell: (r) => {
              if (!r.due_date) return <span className="text-slate-500">No date</span>;
              const days = daysFrom(meta.today, r.due_date);
              return <span className={cx('whitespace-nowrap text-xs', r.status !== 'done' && days < 0 ? 'font-semibold text-accent-600' : r.status !== 'done' && days === 0 ? 'font-semibold text-amber-600' : 'text-slate-600')}>{r.status === 'done' ? `Done · ${relDays(days)}` : relDays(days)}{r.due_time ? ` ${r.due_time}` : ''}</span>;
            },
          },
          { header: 'Linked record', hide: 'lg', cell: (r) => { const link = activityLink(r); return r.related_label ? (link ? <Link to={link} className="text-brand-600 hover:underline" onClick={(e) => e.stopPropagation()}>{r.related_label}</Link> : r.related_label) : '—'; } },
          { header: 'Owner', hide: 'md', cell: (r) => <Person name={r.owner_name} /> },
          { header: 'Status', cell: (r) => <span className={cx('text-xs font-medium', r.status === 'done' ? 'text-emerald-700' : 'text-brand-700')}>{r.status === 'done' ? 'Done' : 'Planned'}</span> },
        ]}
      />
      <ActivityModal id={drawer.id} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="New follow-up">
        <RecordForm
          fields={[
            { name: 'type', label: 'Type', type: 'select', required: true, options: toOptions(meta.activityTypes) },
            { name: 'subject', label: 'Subject', required: true, full: true },
            { name: 'due_date', label: 'Date', type: 'date' },
            { name: 'due_time', label: 'Time', type: 'time' },
            { name: 'related_type', label: 'Linked to', type: 'select', options: Object.entries(RELATED_LABELS).map(([value, label]) => ({ value, label })), placeholder: 'Standalone task' },
            { name: 'related_id', label: 'Record ID', type: 'number', min: 1, hint: 'Pick the record from its own page for a ready-made link (better).', showIf: (v) => Boolean(v.related_type) },
            { name: 'account_hint', label: 'Customer (quick pick)', type: 'select', options: idOptions(accounts, (a) => a.name), placeholder: 'Optional…', showIf: (v) => v.related_type === 'account', derive: (value: any) => ({ related_id: value }) },
            { name: 'opp_hint', label: 'Deal (quick pick)', type: 'select', options: idOptions(opportunities, (o: any) => `${o.opp_no} — ${o.title}`), placeholder: 'Optional…', showIf: (v) => v.related_type === 'opportunity', derive: (value: any) => ({ related_id: value }) },
            { name: 'owner_id', label: 'Owner', type: 'select', options: idOptions(employees, (e) => e.name), placeholder: 'Me' },
            { name: 'notes', label: 'Notes', type: 'textarea', full: true },
          ]}
          initial={{ type: 'Call', due_date: meta.today }}
          onSubmit={(v) => {
            const { account_hint, opp_hint, ...body } = v;
            void account_hint; void opp_hint;
            return create.mutateAsync(body);
          }}
          onCancel={() => url.set({ new: null })}
          submitLabel="Add follow-up"
        />
      </Modal>
          </>
  );
}
