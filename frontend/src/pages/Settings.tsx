import { useState } from 'react';
import { KeyRound, LogOut, Pencil, Plus, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { useAuth, useSession } from '../lib/auth';
import { fmtDateTime, titleCase } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Row } from '../lib/types';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { Drawer, Modal } from '../components/overlay';
import { Avatar, Badge, Button, Card, DefList, Empty, Loading, PageHeader, Status } from '../components/ui';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function CompanyForm({ company, onSaved }: { company: Row; onSaved: () => void }) {
  const meta = useMeta().data!;
  const save = useAction((body: Row) => api('/settings/company', { method: 'PUT', body }), { success: 'Company profile saved', onSuccess: onSaved, silent: true });
  const fields: FieldDef[] = [
    { name: 'name', label: 'Company name', required: true, full: true },
    { name: 'tagline', label: 'Tagline' },
    { name: 'state', label: 'Home state (GST)', type: 'select', required: true, options: toOptions(meta.states) },
    { name: 'gstin', label: 'GSTIN', placeholder: '27ABCDE1234F1Z5' },
    { name: 'email', label: 'Contact email', type: 'email' },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'website', label: 'Website' },
    { name: 'docPrefix', label: 'Document prefix', required: true, hint: '1–6 capital letters, used on quote / order numbers.' },
    { name: 'address', label: 'Address', type: 'textarea', full: true },
    { name: 'bankDetails', label: 'Bank details (printed on quotations)', type: 'textarea', full: true },
    { name: 'quoteTerms', label: 'Standard quotation terms (one per line)', type: 'textarea', full: true },
  ];
  return <RecordForm fields={fields} initial={company} onSubmit={(v) => save.mutateAsync(v)} submitLabel="Save company profile" />;
}

function PolicyForm() {
  const settings = useGet<{ policy: Row }>('/settings');
  const save = useAction((body: Row) => api('/settings/policy', { method: 'PUT', body }), { success: 'Business rules saved', silent: true });
  if (!settings.data) return <Loading />;
  const policy = settings.data.policy;
  return (
    <RecordForm
      fields={[
        { name: 'maxDiscountPercent', label: 'Discount needing approval above (%)', type: 'number', min: 0, max: 100, required: true, hint: 'Sales reps cannot send quotations above this discount without a manager.' },
        { name: 'incentiveThresholdPercent', label: 'Incentive threshold (% of target)', type: 'number', min: 0, max: 500, required: true, hint: 'No incentive below this achievement.' },
        { name: 'weldWarrantyMonths', label: 'Weld warranty (months)', type: 'number', min: 1, max: 120, required: true },
        { name: 'weeklyOffDays', label: 'Weekly off days', type: 'chips', options: DAY_NAMES.map((label, value) => ({ value: String(value), label })) },
      ]}
      initial={{ ...policy, weeklyOffDays: (policy.weeklyOffDays ?? []).map(String) }}
      onSubmit={(v) => save.mutateAsync({ ...v, weeklyOffDays: (v.weeklyOffDays as string[]).map(Number) })}
      submitLabel="Save business rules"
    />
  );
}

function userFields(roles: Record<string, string>, employees: Row[] | undefined, isEdit: boolean): FieldDef[] {
  return [
    { name: 'name', label: 'Full name', required: true },
    { name: 'email', label: 'Login email', type: 'email', required: !isEdit },
    { name: 'role', label: 'Role', type: 'select', required: true, options: Object.entries(roles).map(([value, label]) => ({ value, label })) },
    { name: 'employee_id', label: 'Linked employee (HR)', type: 'select', options: idOptions(employees as any, (e: any) => `${e.name} (${e.emp_code})`), placeholder: 'No HR link' },
    { name: 'password', label: isEdit ? 'New password (leave blank to keep)' : 'Temporary password', type: 'password', required: !isEdit, hint: 'Minimum 8 characters.' },
    ...(isEdit ? [{ name: 'active', label: 'Login active', type: 'checkbox' as const }] : []),
  ];
}

function UserDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const meta = useMeta().data;
  const employees = useLookup('employees').data;
  const { data } = useGet<Row>(id ? `/users/${id}` : null);
  const [editing, setEditing] = useState(false);
  const update = useAction((body: Row) => api(`/users/${id}`, { method: 'PATCH', body }), { success: 'User updated (existing sessions refreshed)', onSuccess: () => setEditing(false), silent: true });
  if (id === null) return null;
  const user = data?.id === id ? data : null;
  return (
    <Drawer open onClose={() => { setEditing(false); onClose(); }} title={user ? user.name : 'User'} subtitle={user && (<>{user.email} · {titleCase(user.role)}</>)} footer={user && !editing && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}>
      {!user || !meta ? <Loading /> : editing ? (
        <RecordForm isEdit fields={userFields(meta.roles, employees, true)} initial={{ ...user, active: Boolean(user.active) }} onSubmit={(v) => {
          const body: Row = { ...v };
          if (!body.password) delete body.password;
          return update.mutateAsync(body);
        }} onCancel={() => setEditing(false)} />
      ) : (
        <DefList
          columns={1}
          items={[
            ['Name', user.name],
            ['Email', user.email],
            ['Role', titleCase(user.role)],
            ['Employee link', user.employee_name ? `${user.employee_name} (${user.emp_code})` : 'Not linked'],
            ['Status', user.active ? <Badge key="a" tone="green">Active</Badge> : <Badge key="a" tone="red">Disabled</Badge>],
            ['Last login', fmtDateTime(user.last_login_at)],
            ['Created', fmtDateTime(user.created_at)],
          ]}
        />
      )}
    </Drawer>
  );
}

export function Settings() {
  const { can, user } = useSession();
  const { logout } = useAuth();
  const meta = useMeta().data;
  const settings = useGet<{ company: Row; policy: Row }>('/settings');
  const url = useUrlState();
  const usersDrawer = useOpenRecord();
  const employees = useLookup('employees').data;
  const createUser = useAction((body: Row) => api('/users', { method: 'POST', body }), { success: 'Login created', onSuccess: () => url.set({ newUser: null }), silent: true });
  const endAllSessions = useAction(() => api('/sessions', { method: 'DELETE' }), { success: 'Signed out everywhere', onSuccess: () => void logout() });

  if (!meta || !settings.data) return <Loading />;
  const company = settings.data.company;
  const canEditSettings = can('settings', 'u');
  const roles = meta.roles;

  return (
    <>
      <PageHeader title="Settings" subtitle="Company profile for quotations, business rules, logins and the audit trail." actions={<Button icon={LogOut} onClick={() => endAllSessions.mutate()}>Sign out everywhere</Button>} />

      <div className="grid shrink-0 gap-4 xl:grid-cols-2">
        <Card title="Company profile" subtitle="Printed on quotation PDFs">
          {canEditSettings ? (
            <CompanyForm key={JSON.stringify(company)} company={company} onSaved={() => settings.refetch()} />
          ) : (
            <DefList items={[['Name', company.name], ['State', company.state], ['GSTIN', company.gstin], ['Email', company.email], ['Phone', company.phone], ['Website', company.website]]} />
          )}
        </Card>

        <Card title="Business rules" subtitle="Discount approvals, incentives, warranty and weekly offs">
          {canEditSettings ? <PolicyForm /> : (
            <DefList
              items={[
                ['Discount approval above', `${settings.data.policy.maxDiscountPercent}%`],
                ['Incentive threshold', `${settings.data.policy.incentiveThresholdPercent}% of target`],
                ['Weld warranty', `${settings.data.policy.weldWarrantyMonths} months`],
                ['Weekly offs', (settings.data.policy.weeklyOffDays ?? []).map((d: number) => DAY_NAMES[d]).join(', ') || 'None'],
              ]}
            />
          )}
        </Card>
      </div>

      {can('users', 'r') && (
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          <div className="mb-3 flex shrink-0 flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-brand-950">Team logins</h2>
              <span className="rule-accent" />
              <p className="mt-2 text-sm text-slate-500">Link every login to an HR employee record so ownership, leave and incentives line up.</p>
            </div>
            {user.role === 'admin' && <Button variant="primary" icon={Plus} onClick={() => url.set({ newUser: 1 })}>New login</Button>}
          </div>
          <ResourceList
            path="/users"
            filters={[
              { name: 'role', label: 'Role', options: Object.entries(roles).map(([value, label]) => ({ value, label })) },
              { name: 'active', label: 'Active', options: [{ value: 1, label: 'Active only' }, { value: 0, label: 'Disabled only' }] },
            ]}
            searchPlaceholder="Name or email…"
            onRowClick={(r) => usersDrawer.open(r.id)}
            columns={[
              { header: 'User', sort: 'name', cell: (r) => <span className="flex items-center gap-3"><Avatar name={r.name} /><span><span className="block font-medium text-slate-900">{r.name}{r.id === user.id && <Badge tone="brand" className="ml-2">You</Badge>}</span><span className="block text-xs text-slate-500">{r.email}</span></span></span> },
              { header: 'Role', cell: (r) => titleCase(r.role) },
              { header: 'Employee', hide: 'md', cell: (r) => r.employee_name ? `${r.employee_name} (${r.emp_code})` : 'Not linked' },
              { header: 'Last login', hide: 'lg', cell: (r) => fmtDateTime(r.last_login_at) },
              { header: 'Status', cell: (r) => r.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Disabled</Badge> },
            ]}
          />
          <UserDrawer id={usersDrawer.id} onClose={usersDrawer.close} />
          <Modal open={url.get('newUser') === '1'} onClose={() => url.set({ newUser: null })} title="New login">
            <RecordForm fields={userFields(roles, employees, false)} onSubmit={(v) => createUser.mutateAsync(v)} onCancel={() => url.set({ newUser: null })} submitLabel="Create login" />
          </Modal>
        </div>
      )}

      {can('settings', 'r') && (
        <div className="mt-6">
          <div className="mb-3">
            <h2 className="flex items-center gap-2 text-xl font-semibold text-brand-950"><ShieldCheck className="size-5 text-brand-600" /> Audit log</h2>
            <span className="rule-accent" />
            <p className="mt-2 text-sm text-slate-500">Who changed what, and when. Record drawers also show their own history.</p>
          </div>
          <ResourceList
            path="/audit"
            filters={[
              { name: 'entity', label: 'Record', options: toOptions(['account', 'contact', 'lead', 'opportunity', 'tender', 'quotation', 'order', 'ticket', 'amc', 'weld', 'batch', 'product', 'employee', 'user', 'settings']) },
              { name: 'action', label: 'Action', options: toOptions(['create', 'update', 'delete', 'convert', 'approve', 'reject', 'revise', 'payment', 'pay', 'cancel']) },
            ]}
            searchPlaceholder="User, summary…"
            empty="No audit entries"
            columns={[
              { header: 'When', cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.created_at)}</span> },
              { header: 'User', cell: (r) => r.user_name || 'System' },
              { header: 'Action', cell: (r) => <Status value={r.action} label={titleCase(r.action)} /> },
              { header: 'Record', hide: 'md', cell: (r) => <span className="capitalize">{titleCase(r.entity)}{r.entity_id ? ` #${r.entity_id}` : ''}</span> },
              { header: 'Summary', cell: (r) => <span className="line-clamp-2 max-w-md text-slate-600">{r.summary || '—'}</span> },
            ]}
          />
        </div>
      )}

      {!can('settings', 'r') && !can('users', 'r') && (
        <Card title="Your account" className="mt-4">
          <DefList items={[['Name', user.name], ['Email', user.email], ['Role', user.roleName], ['Employee code', user.empCode]]} />
          <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><KeyRound className="size-4" /> Use the profile menu (top right) to change your password.</p>
          <Empty icon={ShieldCheck} title="Admin settings are restricted" hint="Company profile, business rules and logins can only be changed by an administrator." />
        </Card>
      )}
    </>
  );
}
