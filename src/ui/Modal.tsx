import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  subtitle?: string;
  /** Higher priority modals sit above and receive Escape/Tab/focus first. */
  priority?: number;
}

interface ModalEntry {
  id: symbol;
  priority: number;
  seq: number;
  dialog: HTMLElement | null;
}

const modalStack: ModalEntry[] = [];
let modalSeq = 0;

function topEntry(): ModalEntry | null {
  let top: ModalEntry | null = null;
  for (const entry of modalStack) {
    if (
      !top ||
      entry.priority > top.priority ||
      (entry.priority === top.priority && entry.seq > top.seq)
    ) {
      top = entry;
    }
  }
  return top;
}

function getFocusable(root: HTMLElement): HTMLElement[] {
  const selectors = [
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'a[href]',
    '[tabindex]:not([tabindex="-1"])'
  ];
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(selectors.join(',')));
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.hidden) return false;
    return el.offsetParent !== null || el === document.activeElement;
  });
}

function focusDialog(dialog: HTMLElement | null): void {
  if (!dialog) return;
  const preferred = dialog.querySelector<HTMLElement>('[data-autofocus]');
  const focusables = getFocusable(dialog);
  const target = preferred ?? focusables[0] ?? dialog;
  try {
    target.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }
}

export function Modal({ title, children, onClose, className = '', subtitle, priority = 10 }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();
  const entryRef = useRef<ModalEntry>({ id: Symbol('modal'), priority, seq: 0, dialog: null });

  useEffect(() => {
    const entry = entryRef.current;
    entry.priority = priority;
    entry.seq = ++modalSeq;
    entry.dialog = dialogRef.current;
    modalStack.push(entry);
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    let raf = 0;
    if (typeof requestAnimationFrame !== 'undefined') {
      raf = requestAnimationFrame(() => {
        if (topEntry()?.id === entry.id) focusDialog(entry.dialog);
      });
    } else {
      focusDialog(entry.dialog);
    }

    const onKeyDown = (ev: KeyboardEvent) => {
      const top = topEntry();
      if (!top || top.id !== entry.id) return;
      const dialog = entry.dialog;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (ev.key === 'Tab' && dialog) {
        const focusables = getFocusable(dialog);
        if (focusables.length === 0) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          dialog.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (ev.shiftKey) {
          if (active === first || active === dialog || !dialog.contains(active)) {
            ev.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialog.contains(active)) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown, true);
      const idx = modalStack.indexOf(entry);
      if (idx >= 0) modalStack.splice(idx, 1);
      const remainingTop = topEntry();
      if (remainingTop) {
        // Focus returns to the next dialog in the stack (e.g. Pause under Settings).
        focusDialog(remainingTop.dialog);
      } else if (previous && document.contains(previous)) {
        try {
          previous.focus({ preventScroll: true });
        } catch {
          /* ignore */
        }
      }
    };
    // priority is fixed per modal instance
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div className="modal-backdrop" role="presentation" style={{ zIndex: 1000 + priority }}>
      <div
        ref={dialogRef}
        className={`modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="modal-header">
          <div>
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
            {subtitle ? <p className="modal-subtitle">{subtitle}</p> : null}
          </div>
          <button type="button" className="btn btn-ghost modal-close" onClick={() => onCloseRef.current()} aria-label="Close dialog">
            Close
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body
  );
}
