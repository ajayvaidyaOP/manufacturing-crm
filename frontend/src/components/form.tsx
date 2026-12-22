// Small schema-driven form: every create/edit screen is a list of FieldDefs.
// Values stay as strings until the server's zod schemas coerce them, and edits send only
// what changed (PATCH), so untouched fields are never overwritten.
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import { Button, cx } from './ui';

export type Option = { value: string | number; label: string; disabled?: boolean };
export type Values = Record<string, any>;

export interface FieldDef {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'email' | 'tel' | 'password' | 'select' | 'textarea' | 'checkbox' | 'chips';
  options?: Option[] | ((values: Values) => Option[]);
  required?: boolean;
  full?: boolean;
  placeholder?: string;
  hint?: ReactNode | ((values: Values) => ReactNode);
  min?: number;
  max?: number;
  step?: number | 'any';
  showIf?: (values: Values) => boolean;
  disabled?: boolean;
  /** Returns other fields to update when this one changes. */
  derive?: (value: any, values: Values) => Values;
}

export const toOptions = (values: readonly string[], label: (v: string) => string = (v) => v): Option[] =>
  values.map((v) => ({ value: v, label: label(v) }));

export const idOptions = (rows: readonly any[] | undefined, label: (r: any) => string): Option[] =>
  (rows ?? []).map((r) => ({ value: r.id, label: label(r) }));

function normalise(field: FieldDef, value: unknown) {
  if (field.type === 'checkbox') return Boolean(value);
  if (field.type === 'chips') return Array.isArray(value) ? value : [];
  return value === null || value === undefined ? '' : String(value);
}

export function useForm(fields: FieldDef[], initial: Values = {}) {
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(fields.map((f) => [f.name, normalise(f, initial[f.name])])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (field: FieldDef, value: any) => {
    setValues((v) => ({ ...v, [field.name]: value, ...field.derive?.(value, { ...v, [field.name]: value }) }));
    if (errors[field.name]) setErrors(({ [field.name]: _, ...rest }) => rest);
  };
  const changed = () =>
    Object.fromEntries(
      fields.filter((f) => JSON.stringify(values[f.name]) !== JSON.stringify(normalise(f, initial[f.name]))).map((f) => [f.name, values[f.name]]),
    );
  return { values, errors, set, setValues, setErrors, changed };
}

export function Field({ label, error, hint, required, children, className }: { label: string; error?: string; hint?: ReactNode; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block min-w-0', className)}>
      <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
        {label}
        {required && <span className="text-accent-500"> *</span>}
      </span>
      {children}
      {error ? <span className="mt-1 block text-xs text-accent-600">{error}</span> : hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function FieldInput({ field, form }: { field: FieldDef; form: ReturnType<typeof useForm> }) {
  const { values, errors } = form;
  if (field.showIf && !field.showIf(values)) return null;
  const value = values[field.name];
  const error = errors[field.name];
  const className = cx('input', error && 'input-error');
  const hint = typeof field.hint === 'function' ? field.hint(values) : field.hint;
  const options = typeof field.options === 'function' ? field.options(values) : (field.options ?? []);

  if (field.type === 'checkbox') {
    return (
      <label className={cx('flex items-center gap-2 pt-1', field.full && 'sm:col-span-2')}>
        <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={value} disabled={field.disabled} onChange={(e) => form.set(field, e.target.checked)} />
        <span className="text-sm font-medium text-slate-800">{field.label}</span>
      </label>
    );
  }

  if (field.type === 'chips') {
    const selected: string[] = value;
    return (
      <div className="sm:col-span-2">
        <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{field.label}</span>
        <div className="flex flex-wrap gap-1.5">
          {options.map((o) => {
            const on = selected.includes(String(o.value));
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => form.set(field, on ? selected.filter((s) => s !== String(o.value)) : [...selected, String(o.value)])}
                className={cx('rounded-full border px-3 py-1.5 text-xs font-semibold transition', on ? 'border-brand-600 bg-brand-600 text-white shadow-xs' : 'border-slate-300 bg-white text-slate-700 hover:border-brand-400 hover:text-brand-700')}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <Field label={field.label} required={field.required} error={error} hint={hint} className={cx(field.full && 'sm:col-span-2')}>
      {field.type === 'select' ? (
        <select className={className} value={value} disabled={field.disabled} required={field.required} onChange={(e) => form.set(field, e.target.value)}>
          <option value="">{field.placeholder ?? 'Select…'}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      ) : field.type === 'textarea' ? (
        <textarea className={className} rows={3} value={value} placeholder={field.placeholder} disabled={field.disabled} required={field.required} onChange={(e) => form.set(field, e.target.value)} />
      ) : (
        <input
          className={className}
          type={field.type ?? 'text'}
          value={value}
          placeholder={field.placeholder}
          required={field.required}
          disabled={field.disabled}
          min={field.min} max={field.max}
          step={field.step ?? (field.type === 'number' ? 'any' : undefined)}
          autoComplete={field.type === 'password' ? 'new-password' : undefined}
          onChange={(e) => form.set(field, e.target.value)}
        />
      )}
    </Field>
  );
}

export const FieldGrid = ({ fields, form }: { fields: FieldDef[]; form: ReturnType<typeof useForm> }) => (
  <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
    {fields.map((field) => (
      <FieldInput key={field.name} field={field} form={form} />
    ))}
  </div>
);

export function RecordForm({
  fields,
  initial,
  onSubmit,
  onCancel,
  submitLabel = 'Save',
  isEdit,
  children,
}: {
  fields: FieldDef[];
  initial?: Values;
  onSubmit: (values: Values) => Promise<unknown>;
  onCancel?: () => void;
  submitLabel?: string;
  /** Send only changed fields. */
  isEdit?: boolean;
  children?: (values: Values) => ReactNode;
}) {
  const form = useForm(fields, initial);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const visible = fields.filter((f) => !f.showIf || f.showIf(form.values)).map((f) => f.name);
      const source = isEdit ? form.changed() : form.values;
      await onSubmit(Object.fromEntries(Object.entries(source).filter(([k]) => visible.includes(k))));
    } catch (error) {
      if (error instanceof ApiError) {
        form.setErrors(error.details);
        setFormError(error.message);
      } else throw error;
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <FieldGrid fields={fields} form={form} />
      {children?.(form.values)}
      {formError && <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">{formError}</p>}
      <div className="flex justify-end gap-2 pt-1">
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
