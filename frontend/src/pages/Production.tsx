import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useSession } from '../lib/auth';
import { fmtDate, num, relDays } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { Drawer, Modal } from '../components/overlay';
import { History } from '../components/record';
import { Badge, Button, DefList, Loading, PageHeader, Progress, Status } from '../components/ui';

function batchCreateFields(meta: Meta, products: Row[] | undefined): FieldDef[] {
  const tracked = (products ?? []).filter((p) => p.batch_tracked);
  return [
    { name: 'product_id', label: 'Product (lot-tracked)', type: 'select', required: true, options: idOptions(tracked as any, (p: any) => `${p.sku} — ${p.name}`), full: true },
    { name: 'mfg_date', label: 'Manufacturing date', type: 'date', required: true },
    { name: 'qty_produced', label: 'Quantity produced', type: 'number', min: 1, required: true },
    { name: 'rail_section', label: 'Rail section', type: 'select', options: toOptions(meta.railSections) },
    { name: 'rail_grade', label: 'Rail grade', type: 'select', options: toOptions(meta.railGrades) },
    { name: 'remarks', label: 'Remarks', type: 'textarea', full: true },
  ];
}

function batchUpdateFields(meta: Meta): FieldDef[] {
  return [
    { name: 'rail_section', label: 'Rail section', type: 'select', options: toOptions(meta.railSections) },
    { name: 'rail_grade', label: 'Rail grade', type: 'select', options: toOptions(meta.railGrades) },
    { name: 'hardness', label: 'Hardness (HB)', type: 'number', min: 0 },
    { name: 'transverse_load', label: 'Transverse load (kN)', type: 'number', min: 0 },
    { name: 'deflection', label: 'Deflection (mm)', type: 'number', min: 0 },
    { name: 'spectro_ok', label: 'Spectro analysis OK', type: 'checkbox' },
    { name: 'macro_ok', label: 'Macro / micro analysis OK', type: 'checkbox' },
    { name: 'qc_status', label: 'In-house QC', type: 'select', options: toOptions(['pending', 'passed', 'failed']) },
    { name: 'inspection_status', label: 'Agency inspection', type: 'select', options: toOptions(['pending', 'passed', 'rejected']) },
    { name: 'inspection_cert_no', label: 'Inspection certificate no.' },
    { name: 'inspected_on', label: 'Inspected on', type: 'date' },
    { name: 'remarks', label: 'Remarks', type: 'textarea', full: true },
  ];
}

function BatchDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useSession();
  const meta = useMeta().data;
  const { data } = useGet<Row>(id ? `/batches/${id}` : null);
  const [editing, setEditing] = useState(false);
  const update = useAction((body: Row) => api(`/batches/${id}`, { method: 'PATCH', body }), { success: 'Lot updated', onSuccess: () => setEditing(false), silent: true });
  if (id === null) return null;
  const lot = data?.id === id ? data : null;
  return (
    <Drawer
      open
      onClose={() => { setEditing(false); onClose(); }}
      title={lot ? `Lot ${lot.batch_no}` : 'Production lot'}
      subtitle={lot && (<>{lot.sku} · {lot.product_name}</>)}
      footer={lot && !editing && can('batches', 'u') && <Button icon={Pencil} onClick={() => setEditing(true)}>Enter QC results</Button>}
      wide
    >
      {!lot || !meta ? <Loading /> : editing ? (
        <>
          <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">QC can be marked <b>passed</b> only with hardness, transverse load, spectro and macro results. Agency inspection needs the certificate number.</p>
          <RecordForm isEdit fields={batchUpdateFields(meta)} initial={lot} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} submitLabel="Save results" />
        </>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">In-house QC</p>
              <div className="mt-1"><Status value={lot.qc_status === 'passed' ? 'passed' : lot.qc_status === 'failed' ? 'failed' : 'pending'} label={lot.qc_status} /></div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Agency inspection</p>
              <div className="mt-1"><Status value={lot.inspection_status === 'passed' ? 'passed' : lot.inspection_status === 'rejected' ? 'failed' : 'pending'} label={lot.inspection_status} /></div>
            </div>
          </div>
          <div>
            <div className="flex justify-between text-sm"><span className="text-slate-500">Available</span><span className="font-medium">{num(lot.qty_available)} of {num(lot.qty_produced)}</span></div>
            <Progress value={Number(lot.qty_produced) ? (Number(lot.qty_available) / Number(lot.qty_produced)) * 100 : 0} className="mt-1.5" tone={lot.expires_in_days !== null && lot.expires_in_days !== undefined && lot.expires_in_days < 60 ? 'amber' : 'brand'} />
            {lot.expiry_date && <p className="mt-1 text-xs text-slate-500">Expires {fmtDate(lot.expiry_date)} ({relDays(lot.expires_in_days)})</p>}
          </div>
          <DefList
            items={[
              ['Product', lot.product_name],
              ['Manufactured', fmtDate(lot.mfg_date)],
              ['Expiry', fmtDate(lot.expiry_date)],
              ['Rail section', lot.rail_section],
              ['Rail grade', lot.rail_grade],
              ['Hardness', lot.hardness !== null && lot.hardness !== undefined ? `${lot.hardness} HB` : null],
              ['Transverse load', lot.transverse_load !== null && lot.transverse_load !== undefined ? `${lot.transverse_load} kN` : null],
              ['Deflection', lot.deflection !== null && lot.deflection !== undefined ? `${lot.deflection} mm` : null],
              ['Spectro analysis', lot.spectro_ok ? 'OK' : 'Not OK / not recorded'],
              ['Macro / micro', lot.macro_ok ? 'OK' : 'Not OK / not recorded'],
              ['Inspection cert', lot.inspection_cert_no],
              ['Inspected on', fmtDate(lot.inspected_on)],
              ['Remarks', lot.remarks],
            ]}
          />
          <History entity="batch" id={lot.id} />
        </div>
      )}
    </Drawer>
  );
}

export function Production() {
  const { can } = useSession();
  const meta = useMeta().data;
  const products = useLookup('products').data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const create = useAction((body: Row) => api<Row>('/batches', { method: 'POST', body }), { success: (r: Row) => `Lot ${r.batch_no} created`, onSuccess: (r) => url.set({ new: null, open: r.id }), silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Production & QC"
        subtitle="Production lots: manufacture, in-house QC, then customer / third-party inspection. Nothing ships before both pass."
        actions={can('batches', 'c') && <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>New lot</Button>}
      />
      <ResourceList
        path="/batches"
        tabs={[
          { id: 'awaiting-qc', label: 'Awaiting QC', params: { qc_status: 'pending' } },
          { id: 'awaiting-insp', label: 'QC passed', params: { qc_status: 'passed', inspection_status: 'pending' } },
          { id: 'usable', label: 'Usable stock', params: { usable: 1 } },
          { id: 'failed', label: 'Failed', params: { qc_status: 'failed' } },
          { id: 'all', label: 'All lots' },
        ]}
        filters={[
          { name: 'qc_status', label: 'QC', options: toOptions(['pending', 'passed', 'failed']) },
          { name: 'inspection_status', label: 'Inspection', options: toOptions(['pending', 'passed', 'rejected']) },
          { name: 'product_id', label: 'Product', options: idOptions((products ?? []).filter((p) => p.batch_tracked), (p) => `${p.sku} — ${p.name}`) },
        ]}
        searchPlaceholder="Lot no, product, cert no…"
        onRowClick={(r) => drawer.open(r.id)}
        columns={[
          {
            header: 'Lot',
            sort: 'batch',
            cell: (r) => (<div className="max-w-64"><p className="font-medium text-slate-900">{r.batch_no}</p><p className="truncate text-xs text-slate-500">{r.sku} · {r.product_name}</p></div>),
          },
          { header: 'Manufactured', sort: 'date', hide: 'md', cell: (r) => fmtDate(r.mfg_date) },
          { header: 'Rail', hide: 'lg', cell: (r) => <span className="whitespace-nowrap text-xs">{[r.rail_section, r.rail_grade].filter(Boolean).join(' · ') || '—'}</span> },
          {
            header: 'Available',
            cell: (r) => (
              <span className="block min-w-28">
                <span className="font-medium">{num(r.qty_available)}</span> <span className="text-xs text-slate-500">of {num(r.qty_produced)}</span>
                <Progress value={Number(r.qty_produced) ? (Number(r.qty_available) / Number(r.qty_produced)) * 100 : 0} className="mt-1 h-1.5" tone={r.expires_in_days !== null && r.expires_in_days !== undefined && r.expires_in_days < 60 ? 'amber' : 'brand'} />
              </span>
            ),
          },
          { header: 'QC', hide: 'sm', cell: (r) => <Status value={r.qc_status === 'passed' ? 'passed' : r.qc_status === 'failed' ? 'failed' : 'pending'} label={r.qc_status} /> },
          { header: 'Inspection', cell: (r) => <Status value={r.inspection_status === 'passed' ? 'passed' : r.inspection_status === 'rejected' ? 'failed' : 'pending'} label={r.inspection_status} /> },
          { header: 'Expiry', sort: 'expiry', hide: 'xl', cell: (r) => r.expiry_date ? <span className={r.expires_in_days < 60 ? 'font-medium text-amber-700' : ''}>{fmtDate(r.expiry_date)}</span> : '—' },
        ]}
      />
      <BatchDrawer id={drawer.id} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="New production lot" size="lg">
        <RecordForm fields={batchCreateFields(meta, products)} initial={{ mfg_date: meta.today }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Create lot" />
      </Modal>
          </>
  );
}
