import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useSession } from '../lib/auth';
import { fmtDate, inr, money, relDays, num } from '../lib/format';
import { useAction, useGet, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../components/list';
import { Drawer, Modal } from '../components/overlay';
import { History } from '../components/record';
import { Badge, Button, DefList, Loading, PageHeader, Progress, Status } from '../components/ui';

export function productFields(meta: Meta): FieldDef[] {
  return [
    { name: 'sku', label: 'SKU', required: true },
    { name: 'name', label: 'Product name', required: true },
    { name: 'category', label: 'Category', type: 'select', required: true, options: toOptions(meta.productCategories) },
    { name: 'unit', label: 'Unit', placeholder: 'Nos / Set / Drum' },
    { name: 'hsn_code', label: 'HSN code' },
    { name: 'gst_rate', label: 'Default GST %', type: 'number', min: 0, max: 100 },
    { name: 'price', label: 'List price (₹)', type: 'number', min: 0 },
    { name: 'stock_qty', label: 'Stock (non-tracked)', type: 'number', min: 0 },
    { name: 'reorder_level', label: 'Reorder level', type: 'number', min: 0 },
    { name: 'spec_ref', label: 'Specification ref.', placeholder: 'e.g. ISO / customer specification' },
    { name: 'image', label: 'Image path', placeholder: '/products/at-welding-kit.jpg', full: true },
    { name: 'batch_tracked', label: 'Lot / batch tracked', type: 'checkbox' },
    { name: 'is_service', label: 'Service (no stock)', type: 'checkbox' },
    { name: 'rdso_approved', label: 'Third-party approved', type: 'checkbox' },
    { name: 'active', label: 'Active', type: 'checkbox' },
    { name: 'shelf_life_months', label: 'Shelf life (months, for lots)', type: 'number', min: 1 },
    { name: 'description', label: 'Description', type: 'textarea', full: true },
  ];
}

function ProductDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useSession();
  const meta = useMeta().data;
  const { data } = useGet<Row>(id ? `/products/${id}` : null);
  const { data: lots } = useGet<{ items: Row[] }>(id ? '/batches' : null, { product_id: id, pageSize: 20 });
  const [editing, setEditing] = useState(false);
  const update = useAction((body: Row) => api(`/products/${id}`, { method: 'PATCH', body }), { success: 'Product updated', onSuccess: () => setEditing(false), silent: true });
  if (id === null) return null;
  const product = data?.id === id ? data : null;
  const low = product && product.reorder_level > 0 && product.available !== null && product.available !== undefined && Number(product.available) <= Number(product.reorder_level);
  return (
    <Drawer
      open
      onClose={() => { setEditing(false); onClose(); }}
      title={product ? product.name : 'Product'}
      subtitle={product && (<>{product.sku} · {product.category}</>)}
      footer={product && !editing && can('products', 'u') && <Button icon={Pencil} onClick={() => setEditing(true)}>Edit</Button>}
      wide
    >
      {!product || !meta ? <Loading /> : editing ? (
        <RecordForm isEdit fields={productFields(meta)} initial={product} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />
      ) : (
        <div className="space-y-5">
          {product.image && <img src={product.image} alt={product.name} className="max-h-64 w-full rounded-xl border border-slate-200 object-cover" />}
          <div className="flex flex-wrap gap-1.5">
            {product.rdso_approved && <Badge tone="green">Approved</Badge>}
            {product.batch_tracked && <Badge tone="brand">Lot tracked</Badge>}
            {product.is_service && <Badge tone="violet">Service</Badge>}
            {!product.active && <Badge tone="red">Inactive</Badge>}
            {low && <Badge tone="amber">Below reorder level</Badge>}
          </div>
          {product.description && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{product.description}</p>}
          <DefList
            items={[
              ['List price', product.price !== undefined && product.price !== null ? inr(product.price) : '—'],
              ['Available to dispatch', product.is_service ? 'Service' : `${num(product.available)} ${product.unit ?? ''}`],
              ['In QC / inspection', product.batch_tracked ? `${num(product.in_qc)} ${product.unit ?? ''}` : '—'],
              ['Plain stock', product.batch_tracked ? 'Via lots' : num(product.stock_qty)],
              ['Reorder level', product.reorder_level ? num(product.reorder_level) : '—'],
              ['HSN / GST', [product.hsn_code, product.gst_rate !== null && product.gst_rate !== undefined ? `${product.gst_rate}%` : null].filter(Boolean).join(' · ')],
              ['Specification', product.spec_ref],
              ['Shelf life', product.shelf_life_months ? `${product.shelf_life_months} months` : '—'],
            ]}
          />
          {product.batch_tracked && (
            <div>
              <h3 className="mb-2 font-semibold text-brand-950">Production lots</h3>
              {!lots?.items.length ? <p className="text-sm text-slate-500">No lots yet.</p> : (
                <ul className="divide-y divide-slate-200/60 rounded-lg border border-slate-200">
                  {lots.items.map((b) => (
                    <li key={b.id} className="px-3 py-2 text-sm">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-800">{b.batch_no}</span>
                        <Status value={b.qc_status === 'passed' ? 'passed' : b.qc_status === 'failed' ? 'failed' : 'pending'} label={`QC ${b.qc_status}`} />
                        <Status value={b.inspection_status === 'passed' ? 'passed' : b.inspection_status === 'rejected' ? 'failed' : 'pending'} label={`Insp. ${b.inspection_status}`} />
                        <span className="ml-auto text-xs text-slate-500">{num(b.qty_available)} / {num(b.qty_produced)} left</span>
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">Mfg {fmtDate(b.mfg_date)}{b.expiry_date ? ` · expires ${fmtDate(b.expiry_date)} (${relDays(b.expires_in_days)})` : ''} · {[b.rail_section, b.rail_grade].filter(Boolean).join(' · ')}</span>
                      <Progress value={Number(b.qty_produced) ? (Number(b.qty_available) / Number(b.qty_produced)) * 100 : 0} className="mt-1.5 h-1.5" tone={b.expires_in_days !== null && b.expires_in_days !== undefined && b.expires_in_days < 60 ? 'amber' : 'brand'} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <History entity="product" id={product.id} />
        </div>
      )}
    </Drawer>
  );
}

export function Products() {
  const { can } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const create = useAction((body: Row) => api<Row>('/products', { method: 'POST', body }), { success: 'Product created', onSuccess: (r) => url.set({ new: null, open: r.id }), silent: true });
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Products & Stock"
        subtitle="Catalogue with live availability — for lot-tracked items only QC-passed, inspected, unexpired lots count."
        actions={can('products', 'c') && <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>New product</Button>}
      />
      <ResourceList
        path="/products"
        tabs={[
          { id: 'all', label: 'All products' },
          { id: 'low', label: 'Low stock', params: { low: 1 } },
          { id: 'lots', label: 'Lot-tracked', params: { batch_tracked: 1 } },
          { id: 'plain', label: 'Plain stock', params: { batch_tracked: 0 } },
        ]}
        filters={[
          { name: 'category', label: 'Category', options: toOptions(meta.productCategories) },
          { name: 'active', label: 'Active', options: [{ value: 1, label: 'Active only' }, { value: 0, label: 'Inactive only' }] },
        ]}
        searchPlaceholder="Name, SKU, HSN…"
        onRowClick={(r) => drawer.open(r.id)}
        empty="No products match"
        columns={[
          {
            header: 'Product',
            sort: 'name',
            cell: (r) => (
              <span className="flex min-w-56 items-center gap-3">
                {r.image ? <img src={r.image} alt="" className="size-11 shrink-0 rounded-lg border border-slate-200 object-cover" /> : <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-500">{r.sku?.slice(0, 3) || '—'}</span>}
                <span className="min-w-0">
                  <span className="block max-w-72 truncate font-medium text-slate-900">{r.name} {r.rdso_approved && <Badge tone="green">Approved</Badge>}</span>
                  <span className="block truncate text-xs text-slate-500">{r.sku} · {r.category}</span>
                </span>
              </span>
            ),
          },
          { header: 'Price', sort: 'price', hide: 'lg', cell: (r) => r.price !== undefined && r.price !== null ? inr(r.price) : '—' },
          {
            header: 'Available',
            sort: 'stock',
            cell: (r) => {
              if (r.is_service) return <Badge tone="violet">Service</Badge>;
              const low = r.reorder_level > 0 && Number(r.available ?? 0) <= Number(r.reorder_level);
              return (
                <span className="whitespace-nowrap">
                  <span className="font-medium text-slate-900">{num(r.available)}</span> <span className="text-xs text-slate-500">{r.unit}</span>
                  {low && <span className="block text-xs font-medium text-amber-700">Reorder at {num(r.reorder_level)}</span>}
                </span>
              );
            },
          },
          { header: 'In QC', hide: 'md', cell: (r) => r.batch_tracked ? num(r.in_qc) : '—' },
          { header: 'Tracking', hide: 'xl', cell: (r) => r.batch_tracked ? <Badge tone="brand">Lot</Badge> : r.is_service ? <Badge tone="violet">Service</Badge> : <Badge>Stock</Badge> },
        ]}
      />
      <ProductDrawer id={drawer.id} onClose={drawer.close} />
      <Modal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} title="New product" size="lg">
        <RecordForm fields={productFields(meta)} initial={{ active: true, gst_rate: 18, unit: 'Nos' }} onSubmit={(v) => create.mutateAsync(v)} onCancel={() => url.set({ new: null })} submitLabel="Create product" />
      </Modal>
          </>
  );
}
