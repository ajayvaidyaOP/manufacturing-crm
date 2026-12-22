import { useState } from 'react';
import { Link } from 'react-router';
import { Check, HandCoins, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, api } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { compactInr, fmtDate } from '../../lib/format';
import { useAction, useGet, useLookup, useMeta } from '../../lib/query';
import type { Row } from '../../lib/types';
import { FieldGrid, idOptions, toOptions, useForm, type FieldDef } from '../../components/form';
import { ResourceList, useOpenRecord, useUrlState } from '../../components/list';
import { Drawer, Modal } from '../../components/overlay';
import { Avatar, Button, DefList, Loading, PageHeader, Status } from '../../components/ui';

const RELATED = [
  { value: 'account', label: 'Customer' },
  { value: 'lead', label: 'Lead (enter ID)' },
  { value: 'opportunity', label: 'Deal' },
  { value: 'tender', label: 'Tender (enter tender no ID)' },
  { value: 'ticket', label: 'Service job (enter ID)' },
  { value: 'amc', label: 'AMC contract' },
];

function CreateExpenseModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const meta = useMeta().data;
  const accounts = useLookup('accounts', null, open).data;
  const opportunities = useLookup('opportunities', null, open).data;
  const contracts = useLookup('contracts', null, open).data;
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const fieldsFor = (type?: string): FieldDef[] => {
    const base: FieldDef[] = [
      { name: 'spent_on', label: 'Date spent', type: 'date', required: true },
      { name: 'category', label: 'Category', type: 'select', required: true, options: toOptions(meta?.expenseCategories ?? []) },
      { name: 'amount', label: 'Amount (₹)', type: 'number', min: 1, required: true, full: true },
      { name: 'description', label: 'What was it for?', required: true, full: true, placeholder: 'Diesel for Pune–Daund site visit' },
      { name: 'related_type', label: 'Linked to (optional)', type: 'select', options: RELATED, placeholder: 'Nothing specific' },
    ];
    if (type === 'account') base.push({ name: 'related_id', label: 'Customer', type: 'select', options: idOptions(accounts as any, (a: any) => a.name) });
    else if (type === 'opportunity') base.push({ name: 'related_id', label: 'Deal', type: 'select', options: idOptions(opportunities as any, (o: any) => `${o.opp_no} — ${o.title}`) });
    else if (type === 'amc') base.push({ name: 'related_id', label: 'AMC contract', type: 'select', options: idOptions(contracts as any, (c: any) => `${c.contract_no} — ${c.title}`) });
    else if (type) base.push({ name: 'related_id', label: 'Record ID', type: 'number', min: 1, hint: 'You will find the ID on the record itself.' });
    return base;
  };
  const form = useForm(fieldsFor(), { spent_on: meta?.today ?? '' });

  if (!open || !meta) return null;
  const fields = fieldsFor(form.values.related_type);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const body: Row = { ...form.values };
      if (!body.related_type) { delete body.related_type; delete body.related_id; }
      await api('/expenses', { method: 'POST', body });
      toast.success('Expense claim submitted');
      onClose();
    } catch (err) {
      if (err instanceof ApiError) { form.setErrors(err.details); setFormError(err.message); }
      else toast.error((err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="New expense claim">
      <form onSubmit={submit} className="space-y-4">
        <FieldGrid fields={fields} form={form} />
        {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={HandCoins} loading={busy}>Submit claim</Button>
        </div>
      </form>
    </Modal>
  );
}

function ExpenseDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { can, user } = useSession();
  const { data } = useGet<Row>(id ? `/expenses/${id}` : null);
  const decide = useAction((variables: { expenseId: number; status: string }) => api(`/expenses/${variables.expenseId}/decide`, { method: 'POST', body: { status: variables.status } }), { success: 'Claim updated', silent: true });
  const pay = useAction((expenseId: number) => api(`/expenses/${expenseId}/pay`, { method: 'POST' }), { success: 'Marked paid — ask Accounts to release the amount' });
  const withdraw = useAction((expenseId: number) => api(`/expenses/${expenseId}`, { method: 'DELETE' }), { success: 'Claim withdrawn', onSuccess: onClose });
  if (id === null) return null;
  const expense = data?.id === id ? data : null;
  const own = expense && expense.employee_id === user.employeeId;
  const canPay = expense && expense.status === 'approved' && can('expenses', 'a') && ['accounts', 'admin'].includes(user.role);
  return (
    <Drawer
      open
      onClose={onClose}
      title={expense ? expense.claim_no : 'Expense claim'}
      subtitle={expense && (<>{expense.category} · <Status value={expense.status} /></>)}
      footer={expense && (
        <>
          {expense.status === 'submitted' && can('expenses', 'a') && (
            <>
              <Button variant="danger" icon={X} loading={decide.isPending} onClick={() => decide.mutate({ expenseId: expense.id, status: 'rejected' })}>Reject</Button>
              <Button variant="success" icon={Check} loading={decide.isPending} onClick={() => decide.mutate({ expenseId: expense.id, status: 'approved' })}>Approve</Button>
            </>
          )}
          {canPay && <Button variant="primary" icon={HandCoins} loading={pay.isPending} onClick={() => pay.mutate(expense.id)}>Mark paid</Button>}
          {expense.status === 'submitted' && (own || user.role === 'admin') && <Button variant="danger" icon={Trash2} onClick={() => withdraw.mutate(expense.id)}>Withdraw</Button>}
        </>
      )}
    >
      {!expense ? <Loading /> : (
        <div className="space-y-5">
          <p className="font-display text-3xl font-semibold text-brand-950">{compactInr(expense.amount)}</p>
          <DefList
            items={[
              ['Claimed by', <PersonLink key="p" id={expense.employee_id} name={expense.employee_name} />],
              ['Employee code', expense.emp_code],
              ['Date spent', fmtDate(expense.spent_on)],
              ['Category', expense.category],
              ['Description', expense.description],
              ['Linked to', expense.related_label || '—'],
              ['Status', <Status key="s" value={expense.status} />],
              expense.decided_by_name && ['Decided by', expense.decided_by_name],
              expense.paid_at && ['Paid on', fmtDate(String(expense.paid_at).slice(0, 10))],
            ]}
          />
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">Flow: employee submits → manager / HR approves → Accounts marks paid. Approved amounts appear against the employee's incentive statement as reimbursables.</p>
        </div>
      )}
    </Drawer>
  );
}

const PersonLink = ({ id, name }: { id: number; name: string }) => (
  <span className="inline-flex items-center gap-2"><Avatar name={name} size="sm" /><Link className="text-brand-600 hover:underline" to={`/hr/employees/${id}`}>{name}</Link></span>
);

export function Expenses() {
  const { can, user } = useSession();
  const meta = useMeta().data;
  const url = useUrlState();
  const drawer = useOpenRecord();
  const employees = useLookup('employees').data;
  if (!meta) return <Loading />;
  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle="Site travel, lodging and material claims — linked to the customer or job they were for."
        actions={<Button variant="primary" icon={Plus} onClick={() => url.set({ new: 1 })}>New claim</Button>}
      />
      <ResourceList
        path="/expenses"
        tabs={[
          { id: 'submitted', label: 'Submitted', params: { status: 'submitted' } },
          { id: 'approved', label: 'Approved', params: { status: 'approved' } },
          { id: 'paid', label: 'Paid', params: { status: 'paid' } },
          { id: 'rejected', label: 'Rejected', params: { status: 'rejected' } },
          { id: 'mine', label: 'My claims', params: { employee_id: user.employeeId ?? -1 } },
          { id: 'all', label: 'All' },
        ]}
        filters={[
          { name: 'status', label: 'Status', options: toOptions(['submitted', 'approved', 'rejected', 'paid']) },
          { name: 'category', label: 'Category', options: toOptions(meta.expenseCategories) },
          { name: 'employee_id', label: 'Employee', options: idOptions(employees, (e) => e.name) },
        ]}
        searchPlaceholder="Claim no, description, employee…"
        onRowClick={(r) => drawer.open(r.id)}
        empty="No expense claims"
        columns={[
          { header: 'Claim', sort: 'date', cell: (r) => (<div className="max-w-56"><p className="truncate font-medium text-slate-900">{r.claim_no}</p><p className="truncate text-xs text-slate-500">{fmtDate(r.spent_on)} · {r.category}</p></div>) },
          { header: 'Employee', hide: 'md', cell: (r) => <PersonLink id={r.employee_id} name={r.employee_name} /> },
          { header: 'Description', cell: (r) => <span className="line-clamp-2 max-w-80 text-slate-700">{r.description}</span> },
          { header: 'Linked to', hide: 'lg', cell: (r) => r.related_label || '—' },
          { header: 'Amount', sort: 'amount', cell: (r) => <span className="font-medium whitespace-nowrap">{compactInr(r.amount)}</span> },
          { header: 'Status', cell: (r) => <Status value={r.status} /> },
          { header: '', hide: 'sm', cell: (r) => r.status === 'submitted' && can('expenses', 'a') ? <BadgeHint>Action needed</BadgeHint> : <span className="hidden" /> },
        ]}
      />
      <ExpenseDrawer id={drawer.id} onClose={drawer.close} />
      {url.get('new') === '1' && <CreateExpenseModal open onClose={() => url.set({ new: null })} />}
    </>
  );
}

const BadgeHint = ({ children }: { children: React.ReactNode }) => <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-600/20">{children}</span>;
