import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button, cx, IconButton } from './ui';

// Only the top-most overlay reacts to Escape.
const stack: symbol[] = [];

function useOverlay(open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const id = Symbol();
    stack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stack.at(-1) === id) closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(id), 1);
      if (!stack.length) document.body.style.overflow = '';
    };
  }, [open]);
}

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: OverlayProps & { size?: 'sm' | 'md' | 'lg' }) {
  useOverlay(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-slate-950/45 backdrop-blur-[3px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className={cx(
          'relative flex max-h-[92dvh] w-full animate-in flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl',
          size === 'sm' ? 'sm:max-w-md' : size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-xl',
        )}
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200/70 px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-extrabold tracking-tight text-slate-900">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
          </div>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200/70 px-5 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, subtitle, children, footer, wide }: OverlayProps & { wide?: boolean }) {
  useOverlay(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-[3px]" onClick={onClose} />
      <aside role="dialog" aria-modal="true" className={cx('relative flex h-full w-full animate-slide flex-col bg-white shadow-2xl', wide ? 'max-w-2xl' : 'max-w-xl')}>
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg leading-snug font-extrabold tracking-tight text-slate-900">{title}</h2>
            {subtitle && <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">{subtitle}</div>}
          </div>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}

interface ConfirmState {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

/** `window.confirm` is blocked inside sandboxed iframes, so confirmations are in-app. */
export function useConfirm() {
  const [state, setState] = useState<ConfirmState | null>(null);
  const dialog = (
    <Modal
      open={state !== null}
      onClose={() => setState(null)}
      title={state?.title ?? ''}
      size="sm"
      footer={
        <>
          <Button onClick={() => setState(null)}>Cancel</Button>
          <Button
            variant={state?.danger ? 'accent' : 'primary'}
            onClick={() => {
              state?.onConfirm();
              setState(null);
            }}
          >
            {state?.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      <p className="text-slate-600">{state?.message}</p>
    </Modal>
  );
  return [dialog, setState] as const;
}
