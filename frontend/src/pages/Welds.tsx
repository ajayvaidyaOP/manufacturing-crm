import { useState } from 'react';
import { Flame, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, api } from '../lib/api';
import { useSession } from '../lib/auth';
import { fmtDate, num } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { FieldGrid, RecordForm, idOptions, toOptions, useForm, type FieldDef } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { Drawer, Modal } from '../components/overlay';
import { History } from '../components/record';
import { Button, Card, DefList, ErrorNote, Loading, PageHeader, Person, Stat, Status } from '../components/ui';
import { BadgeCheck, CircleAlert, Clock3 } from 'lucide-react';

const LINES = ['UP', 'DN', 'Single', 'Yard', 'Loop'];

interface WeldOptions {
  welders: Row[];
  testers: Row[];
  batches: Row[];
}

function weldFields(meta: Meta, accounts: Row[] | undefined, employees: Row[] | undefined, options?: WeldOptions): FieldDef[] {
  return [
    { name: 'welded_on', label: 'Welded on', type: 'date', required: true },
    { name: 'account_id', label: 'Customer / railway', type: 'select', required: true, options: idOptions(accounts as any, (a: any) => a.name) },
    { name: 'order_id', label: 'Order (optional)', type: 'select', options: idOptions(useLookupSafeOrders(accounts), (o: any) => o.order_no), placeholder: 'None' },
    { name: 'project', label: 'Project / work', placeholder: 'DFC WDFC Package…' },
    { name: 'section', label: 'Section', placeholder: 'Pune — Daund' },
    { name: 'km_post', label: 'KM post', placeholder: 'KM 142/8' },
    { name: 'line', label: 'Line', type: 'select', options: toOptions(LINES) },
    { name: 'rail_section', label: 'Rail section', type: 'select', required: true, options: toOptions(meta.railSections) },
    { name: 'rail_grade', label: 'Rail grade', type: 'select', options: toOptions(meta.railGrades) },
    { name: 'weld_type', label: 'Weld type', type: 'select', options: toOptions(meta.weldTypes) },
    { name: 'batch_id', label: 'Portion lot used', type: 'select', options: idOptions(options?.batches as any, (b: any) => `${b.batch_no} · ${b.product_name} · ${num(b.qty_available)} left`), placeholder: 'Select lot (QC + inspection passed)' },
    { name: 'welder_id', label: 'Welder (Welding Certification)', type: 'select', required: true, options: idOptions((options?.welders ?? employees) as any, (e: any) => e.name) },
    { name: 'supervisor_id', label: 'Supervisor', type: 'select', options: idOptions(employees as any, (e: any) => e.name), placeholder: 'Optional' },
    { name: 'remarks', label: 'Remarks', type: 'textarea', full: true },
  ];
}

// Orders lookup is fetched by the component and passed through a ref-free helper below.
function useLookupSafeOrders(_accounts?: Row[]): Row[] {
  return [];
}

function weldUpdateFields(meta: Meta, testers: Row[] | undefined): FieldDef[] {
  return [
    { name: 'project', label: 'Project / work' },
    { name: 'section', label: 'Section' },
    { name: 'km_post', label: 'KM post' },
    { name: 'line', label: 'Line', type: 'select', options: toOptions(LINES) },
    { name: 'usfd_status', label: 'NDT result', type: 'select', options: toOptions(meta.usfdStatuses) },
    { name: 'usfd_tested_on', label: 'Tested on', type: 'date', showIf: (v) => v.usfd_status && v.usfd_status !== 'pending' },
    { name: 'usfd_by', label: 'Tested by (NDT Level-II)', type: 'select', options: idOptions(testers as any, (e: any) => e.name), showIf: (v) => v.usfd_status && v.usfd_status !== 'pending' },
    { name: 'joint_status', label: 'Joint status', type: 'select', options: toOptions(meta.jointStatuses) },
    { name: 'remarks', label: 'Remarks', type: 'textarea', full: true },
  ];
}

function CreateWeldModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const meta = useMeta().data;
  const accounts = useLookup('accounts', null, open).data;
  const employees = useLookup('employees', null, open).data;
  const orders = useLookup('orders', null, open).data;
  const [date, setDate] = useState(meta?.today ?? '');
  const options = useGet<WeldOptions>(open && date ? '/welds/options' : null, { date });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  if (!open || !meta) return null;
  const fields: FieldDef[] = [
    { name: 'welded_on', label: 'Welded on', type: 'date', required: true, derive: (v) => { setDate(String(v)); return {}; } },
    { name: 'account_id', label: 'Customer / railway', type: 'select', required: true, options: idOptions(accounts as any, (a: any) => a.name) },
    { name: 'order_id', label: 'Order (optional)', type: 'select', options: idOptions(orders as any, (o: any) => o.order_no), placeholder: 'None' },
    { name: 'project', label: 'Project / work', placeholder: 'DFC WDFC Package…' },
    { name: 'section', label: 'Section', placeholder: 'Pune — Daund' },
    { name: 'km_post', label: 'KM post', placeholder: 'KM 142/8' },
    { name: 'line', label: 'Line', type: 'select', options: toOptions(LINES) },
    { name: 'rail_section', label: 'Rail section', type: 'select', required: true, options: toOptions(meta.railSections) },
    { name: 'rail_grade', label: 'Rail grade', type: 'select', options: toOptions(meta.railGrades) },
    { name: 'weld_type', label: 'Weld type', type: 'select', options: toOptions(meta.weldTypes) },
    { name: 'batch_id', label: 'Portion lot used', type: 'select', options: idOptions(options.data?.batches as any, (b: any) => `${b.batch_no} · ${b.product_name} · ${num(b.qty_available)} left`), placeholder: 'QC + inspection passed lots' },
    { name: 'welder_id', label: 'Welder (IRS T-19 certified)', type: 'select', required: true, options: idOptions(options.data?.welders as any, (e: any) => e.name) },
    { name: 'supervisor_id', label: 'Supervisor', type: 'select', options: idOptions(employees as any, (e: any) => e.name), placeholder: 'Optional' },
    { name: 'remarks', label: 'Remarks', type: 'textarea', full: true },
  ];
  const form = useForm(fields, { welded_on: meta.today });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const created = await api<Row>('/welds', { method: 'POST', body: form.values });
      toast.success(`${created.weld_no} recorded`);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) { form.setErrors(err.details); setFormError(err.message); }
      else toast.error((err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="Record AT weld" subtitle="Only certified welders and cleared portion lots are offered for the chosen date." size="lg">
      <form onSubmit={submit} className="space-y-4">
        <FieldGrid fields={fields} form={form} />
        {date && options.data && options.data.welders.length === 0 && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><CircleAlert className="mt-0.5 size-4 shrink-0" /> No welder holds a valid Welding Certification certificate on {fmtDate(date)}. Add or renew certificates in HR first.</p>
        )}
        {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={Flame} loading={busy} disabled={!options.data?.welders.length}>Record weld</Button>
        </div>
      </form>
    </Modal>
  );
}

function WeldDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const employees = useLookup('employees').data;
  const { data } = useGet<Row>(id ? `/welds/${id}` : null);
  const detail = data?.id === id ? data : undefined;
  const options = useGet<WeldOptions>(id && detail ? '/welds/options' : null, { date: detail?.usfd_tested_on || meta?.today });
  const [editing, setEditing] = useState(false);
  const update = useAction((body: Row) => api(`/welds/${id}`, { method: 'PATCH', body }), { success: 'Weld updated', onSuccess: () => setEditing(false), silent: true });
  const remove = useAction(() => api(`/welds/${id}`, { method: 'DELETE' }), { success: 'Weld deleted (lot portion returned)', onSuccess: onClose });
  if (id === null) return null;
  const weld = detail;
  return (
    <Drawer
      open
      onClose={() => { setEditing(false); onClose(); }}
      title={weld ? weld.weld_no : 'Weld'}
      subtitle={weld && (<>{fmtDate(weld.welded_on)} · {weld.account_name}{weld.under_warranty && <span className="inline-flex items-center gap-1 text-emerald-700"><BadgeCheck className="size-3.5" /> In warranty</span>}</>)}
      footer={weld && !editing && can('welds', 'u') && (
        <>
          {user.role === 'admin' && <Button variant="danger" onClick={() => remove.mutate()}>Delete</Button>}
          <Button icon={Pencil} onClick={() => setEditing(true)}>Update NDT / joint</Button>
        </>
      )}
      wide
    >
      {!weld || !meta ? <Loading /> : editing ? (
        <RecordForm isEdit fields={weldUpdateFields(meta, options.data?.testers ?? employees)} initial={weld} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} submitLabel="Save weld update" />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg bg-slate-50 p-3 text-center"><p className="text-xs text-slate-500">NDT</p><div className="mt-1"><Status value={weld.usfd_status} /></div></div>
            <div className="rounded-lg bg-slate-50 p-3 text-center"><p className="text-xs text-slate-500">Joint</p><div className="mt-1"><Status value={weld.joint_status} /></div></div>
            <div className="rounded-lg bg-slate-50 p-3 text-center"><p className="text-xs text-slate-500">Warranty till</p><p className="mt-1 font-medium text-slate-800">{fmtDate(weld.warranty_till)}</p><p className="text-[11px] text-slate-500">{weld.under_warranty ? 'covered' : 'expired'}</p></div>
          </div>
          <DefList
            items={[
              ['Customer', weld.account_name],
              ['Project', weld.project],
              ['Section', weld.section],
              ['KM post', weld.km_post],
              ['Line', weld.line],
              ['Rail', [weld.rail_section, weld.rail_grade].filter(Boolean).join(' · ')],
              ['Weld type', weld.weld_type],
              ['Portion lot', weld.batch_no],
              ['Welder', <Person key="w" name={weld.welder_name} />],
              ['Supervisor', <Person key="s" name={weld.supervisor_name} />],
              ['NDT tested', weld.usfd_tested_on ? `${fmtDate(weld.usfd_tested_on)} by ${weld.tester_name ?? '—'}` : 'Not tested yet'],
              ['Remarks', weld.remarks],
            ]}
          />
          {weld.usfd_status === 'defective' && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">This joint failed NDT. Update the joint status after rectification (cut &amp; re-weld).</p>}
          <History entity="weld" id={weld.id} />
        </div>
      )}
    </Drawer>
  );
}

export function Welds() {
  const { can } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const accounts = useLookup('accounts').data;
  const employees = useLookup('employees').data;
  const summary = useGet<{ totals: Row; byWelder: Row[] }>('/welds/summary');
  if (!meta) return <Loading />;
  const t = summary.data?.totals;
  return (
    <>
      <PageHeader
        title="Weld Register"
        subtitle="Every AT joint traced to its portion lot, welder and NDT result — warranty tracked automatically."
        actions={can('welds', 'c') && <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>Record weld</Button>}
      />
      {summary.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat icon={Flame} tone="red" label="Total joints" value={num(t?.total)} />
          <Stat icon={BadgeCheck} tone="green" label="NDT passed" value={num(t?.passed)} />
          <Stat icon={Clock3} tone="amber" label="Awaiting NDT" value={num(t?.pending)} to="/welds?usfd_status=pending" />
          <Stat icon={CircleAlert} tone="red" label="Defective" value={num(t?.defective)} to="/welds?usfd_status=defective" />
        </div>
      )}
      {summary.data && summary.data.byWelder.length > 0 && (
        <Card title="Welder scorecard" subtitle="NDT first-pass picture by welder" className="mb-4">
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {summary.data.byWelder.map((w) => (
              <li key={w.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <span className="flex items-center justify-between gap-2"><span className="truncate font-medium text-slate-800">{w.name}</span><span className="text-xs text-slate-500">{num(w.passed)}/{num(w.total)} passed</span></span>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-200"><span className="block h-full bg-emerald-500" style={{ width: `${w.total ? (Number(w.passed) / Number(w.total)) * 100 : 0}%` }} /></span>
                {Number(w.defective) > 0 && <span className="mt-1 block text-xs text-red-600">{num(w.defective)} defective</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ResourceList
        path="/welds"
        tabs={[
          { id: 'all', label: 'All joints' },
          { id: 'pending', label: 'Awaiting NDT', params: { usfd_status: 'pending' } },
          { id: 'defective', label: 'Defective', params: { usfd_status: 'defective' } },
          { id: 'in-service', label: 'In service', params: { joint_status: 'in_service' } },
        ]}
        filters={[
          { name: 'account_id', label: 'Customer', options: idOptions(accounts, (a) => a.name) },
          { name: 'usfd_status', label: 'NDT', options: toOptions(meta.usfdStatuses) },
          { name: 'joint_status', label: 'Joint', options: toOptions(meta.jointStatuses) },
          { name: 'welder_id', label: 'Welder', options: idOptions(employees, (e) => e.name) },
        ]}
        exportName="welds"
        searchPlaceholder="Weld no, section, KM, lot, welder…"
        onRowClick={(r) => drawer.open(r.id)}
        columns={[
          {
            header: 'Weld',
            sort: 'weld',
            cell: (r) => (<div className="max-w-64"><p className="font-medium text-slate-900">{r.weld_no}</p><p className="truncate text-xs text-slate-500">{r.account_name} · {[r.project, r.section, r.km_post].filter(Boolean).join(' · ')}</p></div>),
          },
          { header: 'Date', sort: 'date', hide: 'md', cell: (r) => fmtDate(r.welded_on) },
          { header: 'Rail', hide: 'lg', cell: (r) => <span className="whitespace-nowrap text-xs">{[r.rail_section, r.rail_grade, r.weld_type].filter(Boolean).join(' · ')}</span> },
          { header: 'Lot', hide: 'xl', cell: (r) => r.batch_no || '—' },
          { header: 'Welder', hide: 'md', cell: (r) => <Person name={r.welder_name} sub={r.supervisor_name} /> },
          { header: 'NDT', cell: (r) => <Status value={r.usfd_status} /> },
          { header: 'Warranty', hide: 'lg', cell: (r) => <span className={r.under_warranty ? 'text-emerald-700' : 'text-slate-500'}>{fmtDate(r.warranty_till)}</span> },
        ]}
      />
      <WeldDrawer id={drawer.id} onClose={drawer.close} />
      {url.get('new') === '1' && <CreateWeldModal open onClose={() => url.set({ new: null })} />}
          </>
  );
}
