import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowRightLeft, Flame, Pencil, Plus, Snowflake, Sun } from 'lucide-react';
import { api } from '../lib/api';
import { useSession } from '../lib/auth';
import { daysFrom, fmtDate, relDays } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { ActivityPanel } from '../components/activity';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { Drawer, Modal } from '../components/overlay';
import { ContactActions, History, OwnerToggle } from '../components/record';
import { Badge, Button, cx, DefList, Loading, PageHeader, Person, Status } from '../components/ui';

const TEMPERATURE = { hot: { icon: Flame, cls: 'text-accent-600 bg-red-50' }, warm: { icon: Sun, cls: 'text-amber-600 bg-amber-50' }, cold: { icon: Snowflake, cls: 'text-sky-600 bg-sky-50' } } as const;

export function Score({ lead }: { lead: Row }) {
  const t = TEMPERATURE[lead.temperature as keyof typeof TEMPERATURE] ?? TEMPERATURE.cold;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold', t.cls)} title={`Lead score ${lead.score}/100`}>
      <t.icon className="size-3.5" />
      {lead.score}
    </span>
  );
}

function leadFields(meta: Meta, employees: Row[] | undefined, isEdit: boolean): FieldDef[] {
  return [
    { name: 'contact_name', label: 'Contact person', required: true },
    { name: 'company_name', label: 'Company' },
    { name: 'source', label: 'Source', type: 'select', options: toOptions(meta.leadSources), required: true },
    { name: 'company_type', label: 'Customer type', type: 'select', options: toOptions(meta.accountTypes) },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'city', label: 'City' },
    { name: 'country', label: 'Country', placeholder: 'India' },
    { name: 'interests', label: 'Interested in', type: 'chips', options: toOptions([...meta.serviceInterests, ...meta.productCategories]) },
    { name: 'message', label: 'Requirement', type: 'textarea', full: true },
    ...(isEdit
      ? ([
          { name: 'status', label: 'Status', type: 'select', options: toOptions(['new', 'contacted', 'qualified', 'disqualified'], (s) => s[0].toUpperCase() + s.slice(1)) },
          { name: 'disqualify_reason', label: 'Why disqualified?', showIf: (v) => v.status === 'disqualified' },
        ] as FieldDef[])
      : []),
    { name: 'owner_id', label: 'Owner', type: 'select', options: idOptions(employees as any, (e: any) => e.name), placeholder: 'Me' },
    { name: 'next_follow_up', label: 'Next follow-up', type: 'date' },
  ];
}

function ConvertModal({ lead, open, onClose }: { lead: Row; open: boolean; onClose: () => void }) {
  const meta = useMeta().data!;
  const accounts = useLookup('accounts', null, open).data;
  const navigate = useNavigate();
  const convert = useAction((body: Row) => api<Row>(`/leads/${lead.id}/convert`, { method: 'POST', body }), {
    success: 'Lead converted to a customer',
    onSuccess: (result) => {
      onClose();
      navigate(result.opportunity_id ? `/pipeline?open=${result.opportunity_id}` : `/accounts/${result.account_id}`);
    },
    silent: true,
  });
  const match = accounts?.find((a) => a.name.toLowerCase() === lead.company_name?.toLowerCase());
  return (
    <Modal open={open} onClose={onClose} title="Convert to customer" subtitle={`${lead.lead_no} · ${lead.contact_name}`} size="lg">
      {!accounts ? (
        <Loading />
      ) : (
        <RecordForm
          fields={[
            { name: 'account_id', label: 'Existing customer (leave empty to create new)', type: 'select', options: idOptions(accounts, (a) => a.name), placeholder: '➕ Create a new customer', full: true },
            { name: 'account_name', label: 'New customer name', required: true, showIf: (v) => !v.account_id },
            { name: 'account_type', label: 'Customer type', type: 'select', required: true, options: toOptions(meta.accountTypes), showIf: (v) => !v.account_id },
            { name: 'account_city', label: 'City', showIf: (v) => !v.account_id },
            { name: 'account_state', label: 'State (for GST)', type: 'select', options: toOptions(meta.states), showIf: (v) => !v.account_id },
            { name: 'create_opportunity', label: 'Create a deal in the pipeline', type: 'checkbox', full: true },
            { name: 'title', label: 'Deal title', full: true, showIf: (v) => v.create_opportunity },
            { name: 'value', label: 'Estimated value (₹)', type: 'number', min: 0, showIf: (v) => v.create_opportunity },
            { name: 'category', label: 'Product line', type: 'select', options: toOptions(meta.productCategories), showIf: (v) => v.create_opportunity },
            { name: 'expected_close', label: 'Expected close', type: 'date', showIf: (v) => v.create_opportunity },
          ]}
          initial={{
            account_id: match?.id,
            account_name: lead.company_name || lead.contact_name,
            account_type: meta.accountTypes.includes(lead.company_type) ? lead.company_type : '',
            account_city: lead.city,
            create_opportunity: true,
            title: `${lead.interests?.[0] ?? 'Requirement'} — ${lead.company_name || lead.contact_name}`,
            category: lead.interests?.find((i: string) => meta.productCategories.includes(i)),
          }}
          onSubmit={({ account_name, account_type, account_city, account_state, ...v }) =>
            convert.mutateAsync(v.account_id ? v : { ...v, account_id: null, account: { name: account_name, type: account_type, city: account_city, state: account_state } })
          }
          onCancel={onClose}
          submitLabel="Convert lead"
        />
      )}
    </Modal>
  );
}

function LeadDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useSession();
  const meta = useMeta().data;
  const employees = useLookup('employees').data;
  const { data: lead } = useGet<Row>(id ? `/leads/${id}` : null);
  const [editing, setEditing] = useState(false);
  const [converting, setConverting] = useState(false);
  const update = useAction((body: Row) => api(`/leads/${id}`, { method: 'PATCH', body }), { success: 'Lead updated', onSuccess: () => setEditing(false), silent: true });
  const open = id !== null;
  if (!open) return null;
  const current = lead && lead.id === id ? lead : null;
  const close = () => {
    setEditing(false);
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      title={current ? current.company_name || current.contact_name : 'Lead'}
      subtitle={
        current && (
          <>
            {current.lead_no} · <Status value={current.status} /> <Score lead={current} />
          </>
        )
      }
      footer={
        current &&
        !editing &&
        current.status !== 'converted' &&
        can('leads', 'u') && (
          <>
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              Edit
            </Button>
            {current.status !== 'disqualified' && (
              <Button variant="primary" icon={ArrowRightLeft} onClick={() => setConverting(true)}>
                Convert to customer
              </Button>
            )}
          </>
        )
      }
    >
      {!current || !meta ? (
        <Loading />
      ) : editing ? (
        <RecordForm isEdit fields={leadFields(meta, employees, true)} initial={current} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />
      ) : (
        <div className="space-y-5">
          <ContactActions phone={current.phone} email={current.email} />
          {current.status === 'converted' && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              Converted →{' '}
              <Link className="font-medium underline" to={`/accounts/${current.account_id}`}>
                {current.account_name}
              </Link>
              {current.opportunity_id && (
                <>
                  {' · '}
                  <Link className="font-medium underline" to={`/pipeline?open=${current.opportunity_id}`}>
                    view deal
                  </Link>
                </>
              )}
            </p>
          )}
          {current.message && <blockquote className="rounded-lg border-l-3 border-brand-400 bg-slate-50 px-3 py-2 text-sm text-slate-700">“{current.message}”</blockquote>}
          {current.interests.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {current.interests.map((i: string) => (
                <Badge key={i} tone="brand">
                  {i}
                </Badge>
              ))}
            </div>
          )}
          <DefList
            items={[
              ['Contact', current.contact_name],
              ['Customer type', current.company_type],
              ['Phone', current.phone],
              ['Email', current.email],
              ['Location', [current.city, current.country].filter(Boolean).join(', ')],
              ['Source', current.source],
              ['Owner', <Person key="o" name={current.owner_name} />],
              ['Next follow-up', fmtDate(current.next_follow_up)],
              ['Received', fmtDate(current.created_at.slice(0, 10))],
              current.disqualify_reason && ['Disqualified because', current.disqualify_reason],
            ]}
          />
          <hr className="border-slate-200/70" />
          <ActivityPanel type="lead" id={current.id} />
          <History entity="lead" id={current.id} />
          <ConvertModal lead={current} open={converting} onClose={() => setConverting(false)} />
        </div>
      )}
    </Drawer>
  );
}

export function Leads() {
  const { can } = useSession();
  const meta = useMeta().data;
  const employees = useLookup('employees').data;
  const drawer = useOpenRecord();
  const url = useUrlState();
  const create = useAction((body: Row) => api<Row>('/leads', { method: 'POST', body }), {
    success: (r: Row) => `${r.lead_no} created`,
    onSuccess: (r) => url.set({ new: null, open: r.id }),
    silent: true,
  });
  if (!meta) return <Loading />;

  return (
    <>
      <PageHeader
        title="Enquiries & Leads"
        subtitle="Website, IndiaMART, exhibitions and phone enquiries — scored so the hottest get called first."
        actions={
          <>
            <Link to="/enquiry" target="_blank" className="text-sm font-medium text-brand-600 hover:underline">
              Website form ↗
            </Link>
            {can('leads', 'c') && (
              <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>
                New lead
              </Button>
            )}
          </>
        }
      />
      <ResourceList
        path="/leads"
        tabs={[
          { id: 'open', label: 'Open', params: { open: 1 } },
          { id: 'new', label: 'New', params: { status: 'new' } },
          { id: 'qualified', label: 'Qualified', params: { status: 'qualified' } },
          { id: 'converted', label: 'Converted', params: { status: 'converted' } },
          { id: 'disqualified', label: 'Disqualified', params: { status: 'disqualified' } },
          { id: 'all', label: 'All' },
        ]}
        filters={[
          { name: 'source', label: 'Source', options: toOptions(meta.leadSources) },
          { name: 'owner_id', label: 'Owner', options: idOptions(employees, (e) => e.name) },
        ]}
        toolbar={<OwnerToggle />}
        exportName="leads"
        searchPlaceholder="Company, contact, phone, lead no…"
        onRowClick={(r) => drawer.open(r.id)}
        empty="No leads here"
        columns={[
          {
            header: 'Lead',
            sort: 'company',
            cell: (r) => (
              <div className="max-w-72">
                <p className="truncate font-medium text-slate-900">{r.company_name || r.contact_name}</p>
                <p className="truncate text-xs text-slate-500">
                  {r.contact_name} · {r.lead_no}
                </p>
              </div>
            ),
          },
          { header: 'Score', sort: 'score', cell: (r) => <Score lead={r} /> },
          { header: 'Interest', hide: 'lg', cell: (r) => <span className="line-clamp-2 max-w-64 text-xs text-slate-600">{r.interests.join(', ') || '—'}</span> },
          { header: 'Source', hide: 'md', cell: (r) => r.source },
          { header: 'Status', cell: (r) => <Status value={r.status} /> },
          { header: 'Owner', hide: 'xl', cell: (r) => <Person name={r.owner_name} /> },
          {
            header: 'Follow-up',
            sort: 'follow_up',
            hide: 'sm',
            cell: (r) => {
              if (!r.next_follow_up || r.status === 'converted' || r.status === 'disqualified') return <span className="text-slate-500">—</span>;
              const days = daysFrom(meta.today, r.next_follow_up);
              return <span className={cx('text-xs', days < 0 ? 'font-semibold text-accent-600' : days === 0 ? 'font-semibold text-amber-600' : 'text-slate-600')}>{relDays(days)}</span>;
            },
          },
        ]}
      />
      <LeadDrawer id={drawer.id} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="New lead" size="lg">
        <RecordForm fields={leadFields(meta, employees, false)} initial={{ source: 'Phone Call' }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Create lead" />
      </Modal>
    </>
  );
}
