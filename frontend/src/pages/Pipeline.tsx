import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { toast } from 'sonner';
import { CalendarClock, FileText, Pencil, Plus, Trophy } from 'lucide-react';
import { api } from '../lib/api';
import { useSession } from '../lib/auth';
import { compactInr, daysFrom, fmtDate, inr, titleCase } from '../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../lib/query';
import type { Meta, Row } from '../lib/types';
import { ActivityPanel } from '../components/activity';
import { idOptions, RecordForm, toOptions, type FieldDef } from '../components/form';
import { useOpenRecord, useUrlState } from '../components/list';
import { Drawer, Modal } from '../components/overlay';
import { History, OwnerToggle } from '../components/record';
import { Avatar, Button, cx, DefList, ErrorNote, Loading, PageHeader, Person, Status, Stepper } from '../components/ui';

export const STAGE_LABELS: Record<string, string> = {
  enquiry: 'Enquiry', technical: 'Technical', quotation: 'Quotation', negotiation: 'Negotiation', won: 'Won', lost: 'Lost',
};

const STAGE_COLOURS: Record<string, string> = {
  enquiry: 'border-t-sky-500', technical: 'border-t-brand-400', quotation: 'border-t-brand-500', negotiation: 'border-t-amber-500',
  won: 'border-t-emerald-500', lost: 'border-t-slate-400',
};

export function oppFields(meta: Meta, lookups: { accounts?: Row[]; contacts?: Row[]; employees?: Row[] }, lockAccount = false): FieldDef[] {
  return [
    { name: 'title', label: 'Deal title', required: true, full: true, placeholder: 'AT welding portions — 60 kg 90 UTS, Pune Division' },
    { name: 'account_id', label: 'Customer', type: 'select', required: true, options: idOptions(lookups.accounts as any, (a: any) => a.name), disabled: lockAccount, derive: () => ({ contact_id: '' }) },
    {
      name: 'contact_id', label: 'Contact', type: 'select',
      options: (v) => idOptions(lookups.contacts?.filter((c) => c.account_id === Number(v.account_id)) as any, (c: any) => c.name),
    },
    { name: 'category', label: 'Product line', type: 'select', options: toOptions(meta.productCategories) },
    { name: 'value', label: 'Value (₹, ex-GST)', type: 'number', min: 0, hint: (v) => (v.value ? compactInr(Number(v.value)) : null) },
    { name: 'stage', label: 'Stage', type: 'select', options: toOptions(meta.oppStages, (s) => STAGE_LABELS[s] ?? s) },
    { name: 'expected_close', label: 'Expected close', type: 'date' },
    { name: 'owner_id', label: 'Owner', type: 'select', options: idOptions(lookups.employees as any, (e: any) => e.name), placeholder: 'Me' },
    { name: 'lost_reason', label: 'Why was it lost?', required: true, full: true, showIf: (v) => v.stage === 'lost' },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];
}

function useOppLookups() {
  return {
    accounts: useLookup('accounts').data,
    contacts: useLookup('contacts').data,
    employees: useLookup('employees').data,
  };
}

export function NewOpportunityModal({ open, onClose, accountId }: { open: boolean; onClose: () => void; accountId?: number }) {
  const meta = useMeta().data;
  const lookups = useOppLookups();
  const create = useAction((body: Row) => api<Row>('/opportunities', { method: 'POST', body }), { success: 'Deal added to the pipeline', onSuccess: onClose, silent: true });
  return (
    <Modal open={open} onClose={onClose} title="New deal" size="lg">
      {meta && (
        <RecordForm
          fields={oppFields(meta, lookups, Boolean(accountId))}
          initial={{ account_id: accountId, stage: 'enquiry' }}
          onSubmit={(v) => create.mutateAsync(accountId ? { ...v, account_id: accountId } : v)}
          onCancel={onClose}
          submitLabel="Create deal"
        />
      )}
    </Modal>
  );
}

function Card({ deal, today, overlay }: { deal: Row; today: string; overlay?: boolean }) {
  const late = deal.expected_close && deal.expected_close < today && deal.stage !== 'won' && deal.stage !== 'lost';
  return (
    <div className={cx('rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm', overlay && 'rotate-2 shadow-xl')}>
      <p className="line-clamp-2 text-[13px] leading-snug font-medium text-slate-900">{deal.title}</p>
      <p className="mt-0.5 truncate text-xs text-slate-500">{deal.account_name}</p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="font-display text-sm font-semibold text-brand-800">{deal.value ? compactInr(deal.value) : '—'}</span>
        <span className="flex items-center gap-1.5">
          {deal.expected_close && (
            <span className={cx('inline-flex items-center gap-1 text-[11px]', late ? 'font-semibold text-accent-600' : 'text-slate-500')}>
              <CalendarClock className="size-3" />
              {daysFrom(today, deal.expected_close) < -1 ? `${-daysFrom(today, deal.expected_close)}d late` : new Date(`${deal.expected_close}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
            </span>
          )}
          {deal.owner_name && <Avatar name={deal.owner_name} size="sm" />}
        </span>
      </div>
    </div>
  );
}

function DraggableCard({ deal, today, onOpen }: { deal: Row; today: string; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: deal.id, data: { deal } });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      {...listeners}
      {...attributes}
      onClick={onOpen}
      className={cx('cursor-grab touch-manipulation rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500', isDragging && 'opacity-30')}
    >
      <Card deal={deal} today={today} />
    </div>
  );
}

function Column({ stage, items, value, today, onOpen }: { stage: string; items: Row[]; value: number; today: string; onOpen: (id: number) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <section ref={setNodeRef} className={cx('flex w-64 shrink-0 flex-col rounded-xl border-t-4 bg-slate-100 ring-1 ring-slate-200 transition xl:w-auto xl:min-w-0 xl:flex-1', STAGE_COLOURS[stage], isOver && 'bg-brand-100 ring-2 ring-brand-400')}>
      <header className="flex items-baseline justify-between gap-2 px-3 pt-2.5 pb-2">
        <h3 className="text-sm font-semibold text-brand-950">
          {STAGE_LABELS[stage]} <span className="font-normal text-slate-500">{items.length}</span>
        </h3>
        <span className="text-xs font-medium text-slate-500">{compactInr(value)}</span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-3">
        {items.map((deal) => (
          <DraggableCard key={deal.id} deal={deal} today={today} onOpen={() => onOpen(deal.id)} />
        ))}
        {!items.length && <p className="rounded-lg border border-dashed border-slate-300 py-6 text-center text-xs font-medium text-slate-500">Drop deals here</p>}
      </div>
    </section>
  );
}

function OppDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can } = useSession();
  const meta = useMeta().data;
  const navigate = useNavigate();
  const lookups = useOppLookups();
  const { data } = useGet<Row>(id ? `/opportunities/${id}` : null);
  const [editing, setEditing] = useState(false);
  const update = useAction((body: Row) => api(`/opportunities/${id}`, { method: 'PATCH', body }), { success: 'Deal updated', onSuccess: () => setEditing(false), silent: true });
  if (id === null) return null;
  const deal = data?.id === id ? data : null;
  const close = () => {
    setEditing(false);
    onClose();
  };
  return (
    <Drawer
      open
      onClose={close}
      title={deal?.title ?? 'Deal'}
      subtitle={deal && (<>{deal.opp_no} <Status value={deal.stage} label={STAGE_LABELS[deal.stage]} /></>)}
      footer={
        deal && !editing && (
          <>
            {can('opportunities', 'u') && (
              <Button icon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            {can('quotations', 'c') && deal.stage !== 'lost' && (
              <Button variant="primary" icon={FileText} onClick={() => navigate(`/quotations/new?account_id=${deal.account_id}&opportunity_id=${deal.id}`)}>
                Create quotation
              </Button>
            )}
          </>
        )
      }
    >
      {!deal || !meta ? (
        <Loading />
      ) : editing ? (
        <RecordForm isEdit fields={oppFields(meta, lookups, true)} initial={deal} onSubmit={(v) => update.mutateAsync(v)} onCancel={() => setEditing(false)} />
      ) : (
        <div className="space-y-5">
          {deal.stage === 'lost' ? (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">Lost: {deal.lost_reason}</p>
          ) : (
            <Stepper steps={['enquiry', 'technical', 'quotation', 'negotiation', 'won'].map((s) => ({ id: s, label: STAGE_LABELS[s] }))} current={deal.stage} />
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-brand-50 p-3">
              <p className="text-xs text-slate-500">Value (ex-GST)</p>
              <p className="font-display text-xl font-semibold text-brand-900">{inr(deal.value)}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Win probability</p>
              <p className="font-display text-xl font-semibold text-brand-900">{deal.probability}%</p>
            </div>
          </div>
          <DefList
            items={[
              ['Customer', <Link key="a" className="text-brand-600 hover:underline" to={`/accounts/${deal.account_id}`}>{deal.account_name}</Link>],
              ['Contact', deal.contact_name],
              ['Product line', deal.category],
              ['Source', deal.source],
              ['Expected close', fmtDate(deal.expected_close)],
              ['Owner', <Person key="o" name={deal.owner_name} />],
              deal.closed_at && ['Closed on', fmtDate(deal.closed_at)],
            ]}
          />
          {deal.notes && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-700">{deal.notes}</p>}
          <hr className="border-slate-200/70" />
          <ActivityPanel type="opportunity" id={deal.id} />
          <History entity="opportunity" id={deal.id} />
        </div>
      )}
    </Drawer>
  );
}

export function Pipeline() {
  const { can } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const owner = url.get('owner_id');
  const query = useGet<{ stages: { stage: string; items: Row[]; count: number; value: number }[] }>('/opportunities/pipeline', { mine: url.get('mine'), owner_id: owner });
  const employees = useLookup('employees').data;
  const [dragging, setDragging] = useState<Row | null>(null);
  const [losing, setLosing] = useState<Row | null>(null);
  const move = useAction(({ id, ...body }: Row) => api(`/opportunities/${id}`, { method: 'PATCH', body }), { silent: false });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    setDragging(null);
    const deal = active.data.current?.deal as Row | undefined;
    if (!deal || !over || over.id === deal.stage) return;
    if (over.id === 'lost') setLosing(deal);
    else move.mutate({ id: deal.id, stage: over.id }, { onSuccess: () => toastStage(deal, String(over.id)) });
  }

  if (query.isError) return <ErrorNote error={query.error} />;
  if (!query.data || !meta) return <Loading />;
  const open = query.data.stages.filter((s) => s.stage !== 'won' && s.stage !== 'lost');

  return (
    <>
      <PageHeader
        title="Deal Pipeline"
        subtitle={`${open.reduce((s, c) => s + c.count, 0)} open deals worth ${compactInr(open.reduce((s, c) => s + c.value, 0))} · drag a card to move it`}
        actions={
          <>
            <OwnerToggle label="My deals" />
            <select className="input w-auto" aria-label="Owner" value={owner} onChange={(e) => url.set({ owner_id: e.target.value })}>
              <option value="">All owners</option>
              {employees?.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
            {can('opportunities', 'c') && (
              <Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>
                New deal
              </Button>
            )}
          </>
        }
      />
      <DndContext
        sensors={sensors}
        onDragStart={({ active }) => setDragging(active.data.current?.deal ?? null)}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div className="-mx-3 flex min-h-0 flex-1 gap-3 overflow-x-auto px-3 pb-1 sm:-mx-6 sm:px-6 xl:mx-0 xl:px-0">
          {query.data.stages.map((s) => (
            <Column key={s.stage} {...s} today={meta.today} onOpen={drawer.open} />
          ))}
        </div>
        <DragOverlay>{dragging && <Card deal={dragging} today={meta.today} overlay />}</DragOverlay>
      </DndContext>
      <p className="mt-2 shrink-0 text-xs text-slate-500">Won and lost columns show deals closed in the last 90 days.</p>

      <OppDrawer id={drawer.id} onClose={drawer.close} />
      <NewOpportunityModal open={url.get('new') === '1'} onClose={() => url.set({ new: null })} />
      <Modal open={losing !== null} onClose={() => setLosing(null)} title="Mark deal as lost" subtitle={losing?.title} size="sm">
        <RecordForm
          fields={[{ name: 'lost_reason', label: 'What went wrong?', type: 'textarea', required: true, full: true, placeholder: 'L1 price was 6% lower; delivery schedule…' }]}
          onSubmit={(v) => move.mutateAsync({ id: losing!.id, stage: 'lost', ...v }).then(() => setLosing(null))}
          onCancel={() => setLosing(null)}
          submitLabel="Mark lost"
        />
      </Modal>
    </>
  );
}

function toastStage(deal: Row, stage: string) {
  if (stage === 'won') {
    toast.success(`Won! ${deal.title}`, { icon: <Trophy className="size-4 text-amber-500" /> });
  } else {
    toast.success(`Moved to ${STAGE_LABELS[stage] ?? titleCase(stage)}`);
  }
}
