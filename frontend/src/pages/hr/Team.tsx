import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Pencil, Plus, UserRoundX } from 'lucide-react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { compactInr, fmtDate } from '../../lib/format';
import { useAction, useLookup, useMeta } from '../../lib/query';
import type { Meta, Row } from '../../lib/types';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../../components/form';
import { ResourceList, useUrlState } from '../../components/list';
import { Modal, useConfirm } from '../../components/overlay';
import { Button, Loading, PageHeader, Person, Status, Avatar, Badge } from '../../components/ui';

export function employeeFields(meta: Meta, employees: Row[] | undefined): FieldDef[] {
  return [
    { name: 'emp_code', label: 'Employee code', required: true, placeholder: 'CDI-015' },
    { name: 'name', label: 'Full name', required: true },
    { name: 'designation', label: 'Designation', placeholder: 'Service Technician' },
    { name: 'department', label: 'Department', type: 'select', required: true, options: toOptions(meta.departments) },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'phone', label: 'Phone', type: 'tel' },
    { name: 'location', label: 'Base location', placeholder: 'Pune / Vasai Works / Site' },
    { name: 'manager_id', label: 'Reports to', type: 'select', options: idOptions(employees as any, (e: any) => e.name), placeholder: 'None' },
    { name: 'date_of_joining', label: 'Date of joining', type: 'date' },
    { name: 'status', label: 'Status', type: 'select', options: toOptions(meta.employeeStatuses), hint: 'Marking inactive disables their login immediately.' },
    { name: 'annual_target', label: 'Annual sales target (₹)', type: 'number', min: 0, hint: 'Sales incentive is measured against this.' },
    { name: 'incentive_percent', label: 'Incentive % of achieved', type: 'number', min: 0, max: 100 },
  ];
}

export function Team() {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const employees = useLookup('employees').data;
  const url = useUrlState();
  const navigate = useNavigate();
  const [confirmDialog, confirm] = useConfirm();
  const create = useAction((body: Row) => api<Row>('/employees', { method: 'POST', body }), { success: 'Employee added', onSuccess: (r) => navigate(`/hr/employees/${r.id}`), silent: true });
  const deactivate = useAction((id: number) => api(`/employees/${id}`, { method: 'PATCH', body: { status: 'inactive' } }), { success: 'Employee marked inactive — login disabled' });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Team"
        subtitle="One employee record drives CRM ownership, weld / NDT eligibility, leave and incentives."
        actions={can('employees', 'c') && <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>Add employee</Button>}
      />
      <ResourceList
        path="/employees"
        tabs={[
          { id: 'active', label: 'Active', params: { status: 'active' } },
          { id: 'notice', label: 'On notice', params: { status: 'on_notice' } },
          { id: 'inactive', label: 'Inactive', params: { status: 'inactive' } },
          { id: 'all', label: 'Everyone' },
        ]}
        filters={[
          { name: 'department', label: 'Department', options: toOptions(meta.departments) },
          { name: 'status', label: 'Status', options: toOptions(meta.employeeStatuses) },
        ]}
        searchPlaceholder="Name, code, designation, phone…"
        onRowClick={(r) => navigate(`/hr/employees/${r.id}`)}
        columns={[
          {
            header: 'Employee',
            sort: 'code',
            cell: (r) => (
              <span className="flex items-center gap-3">
                <Avatar name={r.name} />
                <span><span className="block font-medium text-slate-900">{r.name}{r.id === user.employeeId && <Badge tone="brand" className="ml-2">You</Badge>}</span><span className="block text-xs text-slate-500">{r.emp_code} · {r.designation || '—'}</span></span>
              </span>
            ),
          },
          { header: 'Department', sort: 'department', hide: 'md', cell: (r) => <span>{r.department}<span className="block text-xs text-slate-500">{r.location}</span></span> },
          { header: 'Manager', hide: 'lg', cell: (r) => <Person name={r.manager_name} /> },
          { header: 'Login', hide: 'xl', cell: (r) => r.login_email ? <span>{r.login_email}<span className="block text-xs text-slate-500">{r.user_role}{r.login_active ? '' : ' · disabled'}</span></span> : <span className="text-slate-500">No login</span> },
          { header: 'Target', hide: 'lg', cell: (r) => r.annual_target ? <span className="whitespace-nowrap">{compactInr(r.annual_target)}{r.incentive_percent ? <span className="block text-xs text-slate-500">{r.incentive_percent}% incentive</span> : null}</span> : '—' },
          { header: 'Joined', sort: 'joined', hide: 'xl', cell: (r) => fmtDate(r.date_of_joining) },
          { header: 'Status', cell: (r) => <Status value={r.status} /> },
          {
            header: '', hide: 'sm',
            cell: (r) => can('employees', 'u') && r.status !== 'inactive' && r.id !== user.employeeId ? (
              <Button size="sm" variant="danger" icon={UserRoundX} onClick={(e) => { e.stopPropagation(); confirm({ title: 'Mark inactive?', message: `${r.name}'s login will be disabled right away and they will stop appearing in pickers.`, confirmLabel: 'Mark inactive', danger: true, onConfirm: () => deactivate.mutate(r.id) }); }}>
                Deactivate
              </Button>
            ) : <span className="hidden" />,
          },
        ]}
      />
      {confirmDialog}
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="Add employee" size="lg">
        <RecordForm fields={employeeFields(meta, employees)} initial={{ status: 'active' }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Add employee" />
      </Modal>
                </>
  );
}
