import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Building2, FileText, Flame, Pencil, Plus, ShieldCheck, Truck, Wrench } from 'lucide-react';
import { api } from '../lib/api';
import { useSession } from '../lib/auth';
import { compactInr, fmtDate, inr, titleCase } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { ActivityPanel } from '../components/activity';
import { idOptions, RecordForm, toOptions, type FieldDef, type Values } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { Drawer, Modal } from '../components/overlay';
import { ContactActions, History, OwnerToggle } from '../components/record';
import { Avatar, Badge, Button, Card, DefList, Empty, ErrorNote, Loading, PageHeader, Person, Stat, Status } from '../components/ui';
import { NewOpportunityModal } from './Pipeline';

export function accountFields(meta: Meta, employees: Row[] | undefined): FieldDef[] {
  return [
    { name: 'name', label: 'Customer name', required: true, full: true },
    { name: 'type', label: 'Customer type', type: 'select', required: true, options: toOptions(meta.accountTypes) },
    { name: 'zone', label: 'Zone / division', placeholder: 'Central Railway' },
    { name: 'gstin', label: 'GSTIN', placeholder: '27ABCDE1234F1Z5' },
    { name: 'vendor_code', label: 'Vendor / supplier code' },
    { name: 'rating', label: 'Rating', type: 'select', options: toOptions(['A', 'B', 'C']) },
    { name: 'address', label: 'Address', type: 'textarea', full: true },
    { name: 'city', label: 'City' },
    { name: 'state', label: 'State', type: 'select', options: toOptions(meta.states) },
    { name: 'country', label: 'Country', placeholder: 'India' },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'website', label: 'Website' },
    { name: 'owner_id', label: 'Owner', type: 'select', options: idOptions(employees as any, (e: any) => e.name), placeholder: 'Me' },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];
}

export function contactFields(accounts: Row[] | undefined, lockAccount = false): FieldDef[] {
  return [
    { name: 'account_id', label: 'Customer', type: 'select', required: true, options: idOptions(accounts as any, (a: any) => a.name), disabled: lockAccount },
    { name: 'name', label: 'Name', required: true },
    { name: 'designation', label: 'Designation', placeholder: 'Sr. DEN (Co-ordination)' },
    { name: 'is_primary', label: 'Primary contact for this customer', type: 'checkbox' },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];
}

const ratingTone = (r?: string) => (r === 'A' ? 'green' : r === 'B' ? 'brand' : 'slate');

export function Accounts() {
  const { can } = useSession();
  const meta = useMeta().data;
  const employees = useLookup('employees').data;
  const url = useUrlState();
  const navigate = useNavigate();
  const create = useAction((body: Row) => api<Row>('/accounts', { method: 'POST', body }), { success: 'Customer created', onSuccess: (r) => navigate(`/accounts/${r.id}`), silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Railway divisions, metros, contractors, traders and export customers — one 360° record each."
        actions={
          can('accounts', 'c') && (
            <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>
              New customer
            </Button>
          )
        }
      />
      <ResourceList
        path="/accounts"
        tabs={[
          { id: 'all', label: 'All customers' },
          { id: 'a', label: 'A-rated', params: { rating: 'A' } },
          { id: 'govt', label: 'Government / PSU', params: { type: 'Government / PSU' } },
          { id: 'export', label: 'Export', params: { type: 'Export Customer' } },
        ]}
        filters={[
          { name: 'type', label: 'Type', options: toOptions(meta.accountTypes) },
          { name: 'state', label: 'State', options: toOptions(meta.states) },
          { name: 'rating', label: 'Rating', options: toOptions(['A', 'B', 'C']) },
          { name: 'owner_id', label: 'Owner', options: idOptions(employees, (e) => e.name) },
        ]}
        toolbar={<OwnerToggle />}
        exportName="accounts"
        searchPlaceholder="Name, city, GSTIN, vendor code…"
        onRowClick={(r) => navigate(`/accounts/${r.id}`)}
        empty="No customers yet"
        columns={[
          {
            header: 'Customer',
            sort: 'name',
            cell: (r) => (
              <span className="flex max-w-80 items-center gap-3">
                <Avatar name={r.name} />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-900">{r.name}</span>
                  <span className="block truncate text-xs text-slate-500">{r.type} · {[r.city, r.state].filter(Boolean).join(', ')}</span>
                </span>
                {r.rating && <Badge tone={ratingTone(r.rating)}>{r.rating}</Badge>}
              </span>
            ),
          },
          { header: 'Lifetime value', sort: 'value', hide: 'md', cell: (r) => <span className="whitespace-nowrap">{r.lifetime_value ? compactInr(r.lifetime_value) : '—'}</span> },
          { header: 'Open deals', sort: 'opps', hide: 'lg', cell: (r) => r.open_opps || '—' },
          { header: 'GSTIN', hide: 'xl', cell: (r) => r.gstin || '—' },
          { header: 'Owner', hide: 'sm', cell: (r) => <Person name={r.owner_name} /> },
        ]}
      />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="New customer" size="lg">
        <RecordForm fields={accountFields(meta, employees)} initial={{ country: 'India' }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Create customer" />
      </Modal>
    </>
  );
}

interface Overview {
  account: Row;
  contacts?: Row[];
  opportunities?: Row[];
  quotations?: Row[];
  orders?: Row[];
  tickets?: Row[];
  contracts?: Row[];
  welds?: Row;
}

function SectionList({ title, empty, children }: { title: string; empty: string; children?: React.ReactNode }) {
  const items = children ? true : false;
  return (
    <Card title={title} flush>
      {items ? children : <p className="px-4 py-5 text-sm text-slate-500">{empty}</p>}
    </Card>
  );
}

export function AccountDetail() {
  const { id } = useParams();
  const accountId = Number(id);
  const { can } = useSession();
  const meta = useMeta().data;
  const employees = useLookup('employees').data;
  const accounts = useLookup('accounts').data;
  const query = useGet<Overview>(accountId ? `/accounts/${accountId}/overview` : null);
  const [editing, setEditing] = useState(false);
  const [dealOpen, setDealOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const update = useAction((body: Row) => api(`/accounts/${accountId}`, { method: 'PATCH', body }), { success: 'Customer updated', onSuccess: () => setEditing(false), silent: true });
  const createContact = useAction((body: Row) => api('/contacts', { method: 'POST', body }), { success: 'Contact added', onSuccess: () => setContactOpen(false), silent: true });
  if (query.isError) return <ErrorNote error={query.error} />;
  if (!query.data || !meta) return <Loading />;
  const { account } = query.data;
  const balance = (query.data.orders ?? []).reduce((s, o) => s + Math.max(Number(o.total) - Number(o.amount_received), 0), 0);

  return (
    <>
      <PageHeader
        title={account.name}
        subtitle={`${account.type}${account.zone ? ` · ${account.zone}` : ''}${account.rating ? ` · ${account.rating}-rated` : ''}`}
        actions={
          <>
            <ContactActions phone={account.phone} email={account.email} />
            {can('accounts', 'u') && (
              <Button icon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            {can('opportunities', 'c') && (
              <Button variant="primary" icon={Plus} onClick={() => setDealOpen(true)}>
                New deal
              </Button>
            )}
          </>
        }
      />

      <div className="grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Building2} label="Lifetime order value" value={compactInr(account.lifetime_value)} sub="Excludes cancelled orders" />
        <Stat icon={FileText} tone="violet" label="Open deals" value={account.open_opps ?? 0} sub={compactInr((query.data.opportunities ?? []).filter((o) => o.stage !== 'won' && o.stage !== 'lost').reduce((s, o) => s + Number(o.value ?? 0), 0))} to="/pipeline" />
        <Stat icon={Truck} tone="amber" label="Balance receivable" value={compactInr(balance)} sub={`${query.data.orders?.length ?? 0} order(s)`} to={`/orders?account_id=${account.id}`} />
        <Stat icon={Flame} tone="red" label="Welds" value={query.data.welds?.total ?? '—'} sub={query.data.welds ? `${query.data.welds.passed ?? 0} NDT passed · ${query.data.welds.defective ?? 0} defective` : undefined} to={`/welds?account_id=${account.id}`} />
      </div>

      <div className="mt-4 grid min-h-0 flex-1 gap-4 overflow-y-auto pr-1 xl:grid-cols-3">
        <div className="space-y-4">
          <Card title="Customer details">
            <DefList
              columns={1}
              items={[
                ['Address', [account.address, account.city, account.state, account.country].filter(Boolean).join(', ')],
                ['GSTIN', account.gstin],
                ['Vendor code', account.vendor_code],
                ['Phone', account.phone],
                ['Email', account.email],
                ['Website', account.website && <a key="w" className="text-brand-600 hover:underline" href={account.website.startsWith('http') ? account.website : `https://${account.website}`} target="_blank" rel="noreferrer">{account.website}</a>],
                ['Owner', <Person key="o" name={account.owner_name} />],
              ]}
            />
            {account.notes && <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-700">{account.notes}</p>}
          </Card>
          <Card title="Follow-ups & notes">
            <ActivityPanel type="account" id={account.id} />
          </Card>
          <History entity="account" id={account.id} />
        </div>

        <div className="space-y-4 xl:col-span-2">
          <SectionList title="Contacts" empty="No contacts yet">
            {query.data.contacts?.length ? (
              <ul className="divide-y divide-slate-200/60">
                {query.data.contacts.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <Avatar name={c.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-800">{c.name} {c.is_primary && <Badge tone="green">Primary</Badge>}</span>
                      <span className="block truncate text-xs text-slate-500">{c.designation}</span>
                    </span>
                    <ContactActions phone={c.phone} email={c.email} size="sm" />
                  </li>
                ))}
              </ul>
            ) : undefined}
            {can('contacts', 'c') && (
              <div className="border-t border-slate-200/70 px-4 py-3">
                <Button size="sm" icon={Plus} onClick={() => setContactOpen(true)}>Add contact</Button>
              </div>
            )}
          </SectionList>

          <SectionList title="Deals" empty="No deals yet">
            {query.data.opportunities?.length ? (
              <ul className="divide-y divide-slate-200/60">
                {query.data.opportunities.map((o) => (
                  <li key={o.id}>
                    <Link to={`/pipeline?open=${o.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-800">{o.title}</span>
                        <span className="text-xs text-slate-500">{o.opp_no} · closes {fmtDate(o.expected_close)}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="text-sm font-medium">{o.value ? compactInr(o.value) : '—'}</span>
                        <Status value={o.stage} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : undefined}
          </SectionList>

          <div className="grid gap-4 lg:grid-cols-2">
            <SectionList title="Quotations" empty="No quotations yet">
              {query.data.quotations?.length ? (
                <ul className="divide-y divide-slate-200/60">
                  {query.data.quotations.map((q) => (
                    <li key={q.id}>
                      <Link to={`/quotations/${q.id}`} className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50">
                        <span><span className="block text-sm font-medium">{q.quote_no}</span><span className="text-xs text-slate-500">{fmtDate(q.quote_date)}</span></span>
                        <span className="flex items-center gap-2"><span className="text-sm">{inr(q.total)}</span><Status value={q.status} /></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : undefined}
            </SectionList>
            <SectionList title="Orders" empty="No orders yet">
              {query.data.orders?.length ? (
                <ul className="divide-y divide-slate-200/60">
                  {query.data.orders.map((o) => (
                    <li key={o.id}>
                      <Link to={`/orders/${o.id}`} className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50">
                        <span><span className="block text-sm font-medium">{o.order_no}</span><span className="text-xs text-slate-500">{o.po_number || ''}</span></span>
                        <span className="flex items-center gap-2"><span className="text-sm">{compactInr(o.total)}</span><Status value={o.status} /></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : undefined}
            </SectionList>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <SectionList title="Service jobs" empty="No service jobs yet">
              {query.data.tickets?.length ? (
                <ul className="divide-y divide-slate-200/60">
                  {query.data.tickets.map((t) => (
                    <li key={t.id}>
                      <Link to={`/service?open=${t.id}`} className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50">
                        <span className="min-w-0"><Wrench className="mr-1 inline size-3.5 text-slate-500" /><span className="text-sm font-medium">{t.title}</span><span className="block text-xs text-slate-500">{t.ticket_no} · {fmtDate(t.scheduled_date)}</span></span>
                        <Status value={t.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : undefined}
            </SectionList>
            <SectionList title="AMC contracts" empty="No AMC contracts">
              {query.data.contracts?.length ? (
                <ul className="divide-y divide-slate-200/60">
                  {query.data.contracts.map((c) => (
                    <li key={c.id}>
                      <Link to={`/amc?open=${c.id}`} className="flex items-center justify-between px-4 py-2.5 hover:bg-slate-50">
                        <span><ShieldCheck className="mr-1 inline size-3.5 text-slate-500" /><span className="text-sm font-medium">{c.title}</span><span className="block text-xs text-slate-500">{c.contract_no} · {fmtDate(c.start_date)} – {fmtDate(c.end_date)}</span></span>
                        <span className="text-sm">{c.value ? compactInr(c.value) : '—'}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : undefined}
            </SectionList>
          </div>
        </div>
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit customer" size="lg">
        {editing && <RecordForm isEdit fields={accountFields(meta, employees)} initial={account} onSubmit={(v: Values) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />}
      </Modal>
      <Modal open={contactOpen} onClose={() => setContactOpen(false)} title="New contact" size="lg">
        <RecordForm fields={contactFields(accounts, true)} initial={{ account_id: account.id }} onSubmit={(v) => createContact.mutateAsync(v)} onCancel={() => setContactOpen(false)} submitLabel="Add contact" />
      </Modal>
      <NewOpportunityModal open={dealOpen} onClose={() => setDealOpen(false)} accountId={account.id} />
    </>
  );
}

export function Contacts() {
  const { can } = useSession();
  const accounts = useLookup('accounts').data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const navigate = useNavigate();
  const create = useAction((body: Row) => api<Row>('/contacts', { method: 'POST', body }), { success: 'Contact added', onSuccess: (r) => url.set({ new: null, open: r.id }), silent: true });
  return (
    <>
      <PageHeader
        title="Contacts"
        subtitle="The people at every customer — DENs, purchase managers, store officers."
        actions={
          can('contacts', 'c') && (
            <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>
              New contact
            </Button>
          )
        }
      />
      <ResourceList
        path="/contacts"
        filters={[{ name: 'account_id', label: 'Customer', options: idOptions(accounts, (a) => a.name) }]}
        searchPlaceholder="Person, designation, phone, email…"
        onRowClick={(r) => drawer.open(r.id)}
        columns={[
          {
            header: 'Contact',
            sort: 'name',
            cell: (r) => (
              <span className="flex items-center gap-3">
                <Avatar name={r.name} />
                <span>
                  <span className="block font-medium text-slate-900">{r.name} {r.is_primary && <Badge tone="green">Primary</Badge>}</span>
                  <span className="block text-xs text-slate-500">{r.designation || '—'}</span>
                </span>
              </span>
            ),
          },
          { header: 'Customer', sort: 'account', cell: (r) => <Link className="text-brand-600 hover:underline" to={`/accounts/${r.account_id}`} onClick={(e) => e.stopPropagation()}>{r.account_name}</Link> },
          { header: 'Phone', hide: 'md', cell: (r) => <ContactActions phone={r.phone} email={r.email} size="sm" /> },
        ]}
      />
      <ContactDrawer id={drawer.id} accounts={accounts} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="New contact" size="lg">
        <RecordForm fields={contactFields(accounts)} initial={{ account_id: url.get('account_id') || undefined }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Add contact" />
      </Modal>
          </>
  );
}

function ContactDrawer({ id, accounts, onClose }: { id: number | null; accounts?: Row[]; onClose: () => void }) {
  const { can } = useSession();
  const { data } = useGet<Row>(id ? `/contacts/${id}` : null);
  const [editing, setEditing] = useState(false);
  const navigate = useNavigate();
  const update = useAction((body: Row) => api(`/contacts/${id}`, { method: 'PATCH', body }), { success: 'Contact updated', onSuccess: () => setEditing(false), silent: true });
  if (id === null) return null;
  const contact = data?.id === id ? data : null;
  return (
    <Drawer
      open
      onClose={() => { setEditing(false); onClose(); }}
      title={contact ? contact.name : 'Contact'}
      subtitle={contact && (<>{contact.designation} · {contact.account_name}</>)}
      footer={contact && !editing && can('contacts', 'u') && (
        <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>
      )}
    >
      {!contact ? <Loading /> : editing ? (
        <RecordForm isEdit fields={contactFields(accounts)} initial={contact} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />
      ) : (
        <div className="space-y-5">
          <ContactActions phone={contact.phone} email={contact.email} />
          <DefList
            items={[
              ['Customer', <button key="a" type="button" className="text-brand-600 hover:underline" onClick={() => navigate(`/accounts/${contact.account_id}`)}>{contact.account_name}</button>],
              ['Designation', contact.designation],
              ['Phone', contact.phone],
              ['Email', contact.email],
              ['Primary contact', contact.is_primary ? 'Yes' : 'No'],
            ]}
          />
          {contact.notes && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-700">{contact.notes}</p>}
          <hr className="border-slate-200/70" />
          <ActivityPanel type="account" id={contact.account_id} />
          <History entity="contact" id={contact.id} />
        </div>
      )}
    </Drawer>
  );
}
