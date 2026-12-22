import { useState } from 'react';
import { Link } from 'react-router';
import { BadgeCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { fmtDate, relDays } from '../../lib/format';
import { useAction, useGet, useList, useMeta } from '../../lib/query';
import type { Meta, Row } from '../../lib/types';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../../components/list';
import { Drawer, Modal, useConfirm } from '../../components/overlay';
import { Avatar, Button, DefList, Loading, PageHeader, Status } from '../../components/ui';

function certFields(meta: Meta, employees: Row[] | undefined): FieldDef[] {
  return [
    { name: 'employee_id', label: 'Employee', type: 'select', required: true, options: idOptions(employees as any, (e: any) => `${e.name}${e.emp_code ? ` (${e.emp_code})` : ''}`) },
    { name: 'type', label: 'Certificate type', type: 'select', required: true, options: toOptions(meta.certTypes), full: true },
    { name: 'certificate_no', label: 'Certificate number' },
    { name: 'issued_by', label: 'Issued by', placeholder: 'Certifying body / training institute' },
    { name: 'issued_on', label: 'Issued on', type: 'date' },
    { name: 'valid_till', label: 'Valid till', type: 'date' },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];
}

function CertDrawer({ id, employees, onClose }: { id: number | null; employees?: Row[]; onClose: () => void }) {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const { data } = useGet<Row>(id ? `/certifications/${id}` : null);
  const [editing, setEditing] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const update = useAction((body: Row) => api(`/certifications/${id}`, { method: 'PATCH', body }), { success: 'Certificate updated', onSuccess: () => setEditing(false), silent: true });
  const remove = useAction(() => api(`/certifications/${id}`, { method: 'DELETE' }), { success: 'Certificate deleted', onSuccess: onClose });
  if (id === null) return null;
  const cert = data?.id === id ? data : null;
  return (
    <>
      <Drawer
        open
        onClose={() => { setEditing(false); onClose(); }}
        title={cert ? cert.type : 'Certificate'}
        subtitle={cert && (<><Status value={cert.state} /> {cert.days_left !== null && cert.days_left !== undefined ? relDays(cert.days_left) : ''}</>)}
        footer={cert && !editing && (
          <>
            {user.role === 'admin' && <Button variant="danger" icon={Trash2} onClick={() => confirm({ title: 'Delete certificate?', message: 'The employee will immediately stop being eligible for jobs needing this certificate.', confirmLabel: 'Delete', danger: true, onConfirm: () => remove.mutate() })}>Delete</Button>}
            {can('certifications', 'u') && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}
          </>
        )}
      >
        {!cert || !meta ? <Loading /> : editing ? (
          <RecordForm isEdit fields={certFields(meta, employees)} initial={cert} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />
        ) : (
          <div className="space-y-5">
            <DefList
              items={[
                ['Employee', <Link key="e" className="text-brand-600 hover:underline" to={`/hr/employees/${cert.employee_id}`}>{cert.employee_name}</Link>],
                ['Department', cert.department],
                ['Certificate no.', cert.certificate_no],
                ['Issued by', cert.issued_by],
                ['Issued on', fmtDate(cert.issued_on)],
                ['Valid till', fmtDate(cert.valid_till)],
                ['State', <Status key="s" value={cert.state} />],
                ['Notes', cert.notes],
              ]}
            />
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">Welding Certification is required to record welds; NDT Level-II is required to mark NDT results. Expired certificates block assignment automatically.</p>
          </div>
        )}
      </Drawer>
      {confirmDialog}
    </>
  );
}

export function Certifications() {
  const { can } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const employees = useList<Row>('/employees', { pageSize: 200 }).data?.items;
  const create = useAction((body: Row) => api<Row>('/certifications', { method: 'POST', body }), { success: 'Certificate added', onSuccess: (r) => url.set({ new: null, open: r.id }), silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Certifications"
        subtitle="Skill certificates with expiry tracking — the system refuses expired welders and testers."
        actions={can('certifications', 'c') && <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>Add certificate</Button>}
      />
      <ResourceList
        path="/certifications"
        tabs={[
          { id: 'all', label: 'All' },
          { id: 'expiring', label: 'Expiring ≤ 60 days', params: { state: 'expiring' } },
          { id: 'expired', label: 'Expired', params: { state: 'expired' } },
          { id: 'valid', label: 'Valid', params: { state: 'valid' } },
        ]}
        filters={[
          { name: 'type', label: 'Certificate', options: toOptions(meta.certTypes) },
          { name: 'state', label: 'State', options: toOptions(['valid', 'expiring', 'expired']) },
          { name: 'employee_id', label: 'Employee', options: idOptions(employees, (e) => e.name) },
        ]}
        searchPlaceholder="Employee, certificate no, type…"
        onRowClick={(r) => drawer.open(r.id)}
        columns={[
          {
            header: 'Employee',
            sort: 'employee',
            cell: (r) => (
              <span className="flex items-center gap-3">
                <Avatar name={r.employee_name} />
                <span><span className="block font-medium text-slate-900">{r.employee_name}</span><span className="block text-xs text-slate-500">{r.department}</span></span>
              </span>
            ),
          },
          { header: 'Certificate', cell: (r) => <span><span className="block font-medium text-slate-800">{r.type}</span><span className="block text-xs text-slate-500">{r.certificate_no || '—'}{r.issued_by ? ` · ${r.issued_by}` : ''}</span></span> },
          { header: 'Issued', hide: 'lg', cell: (r) => fmtDate(r.issued_on) },
          { header: 'Valid till', sort: 'valid', hide: 'md', cell: (r) => r.valid_till ? <span className={r.state === 'expiring' ? 'font-semibold text-amber-700' : r.state === 'expired' ? 'font-semibold text-accent-600' : ''}>{fmtDate(r.valid_till)}<span className="block text-xs font-normal text-slate-500">{relDays(r.days_left)}</span></span> : 'No expiry' },
          { header: 'State', cell: (r) => <span className="inline-flex items-center gap-1.5"><BadgeCheck className="size-4 text-slate-300" /><Status value={r.state} /></span> },
        ]}
      />
      <CertDrawer id={drawer.id} employees={employees} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="Add certificate" size="lg">
        <RecordForm fields={certFields(meta, employees)} initial={{ employee_id: url.get('employee_id') || undefined }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Add certificate" />
      </Modal>
    </>
  );
}
