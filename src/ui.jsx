import { useEffect, useRef, useState } from 'preact/hooks';
import * as db from './db.js';
import { notify } from './store.js';

// ---------- helpers ----------

export const run = (fn) => async (...a) => {
  await fn(...a);
  notify();
};

export function ago(iso) {
  if (!iso) return '';
  const days = Math.round((db.startOfDay(db.now()) - db.startOfDay(new Date(iso).getTime())) / db.DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}
export function until(iso) {
  const days = Math.round((db.startOfDay(new Date(iso).getTime()) - db.startOfDay(db.now())) / db.DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}
export const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
export const fmtDateTime = (iso) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const isToday = (iso) => iso && db.startOfDay(new Date(iso).getTime()) === db.startOfDay(db.now());

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type=hidden]):not([hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Safari doesn't focus buttons when tapped, so remember the last tapped control as a fallback trigger.
let lastTapped = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => (lastTapped = e.target.closest && e.target.closest('button, a')), true);
}

// Sheet keyboard behaviour: Escape closes, Tab stays inside, focus returns to the trigger on close.
export function useSheetFocus(ref, active, onClose, triggerRef) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!active) return;
    const focused = document.activeElement;
    const trigger =
      (triggerRef && triggerRef.current) || (focused && focused !== document.body ? focused : lastTapped);
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) {
      const first = el.querySelector(FOCUSABLE);
      first && first.focus();
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
      } else if (e.key === 'Tab' && el) {
        const items = [...el.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (trigger && trigger !== document.body && trigger.isConnected && trigger.focus) trigger.focus();
    };
  }, [active]);
}

export function Sheet({ title, onClose, children }) {
  const ref = useRef();
  useSheetFocus(ref, true, onClose);
  return (
    <div class="backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

// Text prompt sheet (used for notes and answer notes)
export function PromptSheet({ title, placeholder, okLabel = 'Save', onOk, onClose, allowEmpty = false, initial = '', children }) {
  const [text, setText] = useState(initial || '');
  const ref = useRef();
  useEffect(() => ref.current && ref.current.focus(), []);
  const ok = async () => {
    if (!allowEmpty && !text.trim()) return;
    await onOk(text);
    onClose();
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <textarea ref={ref} rows={3} placeholder={placeholder} value={text} onInput={(e) => setText(e.target.value)} />
      <div class="row-btns">
        <button class="ghost" onClick={onClose}>Cancel</button>
        <button class="primary" onClick={ok}>{okLabel}</button>
      </div>
    </Sheet>
  );
}

export function ConfirmSheet({ title, body, okLabel, onOk, onClose, danger }) {
  return (
    <Sheet title={title} onClose={onClose}>
      {body && <p>{body}</p>}
      <div class="row-btns">
        <button class="ghost" onClick={onClose}>Cancel</button>
        <button
          class={danger ? 'danger' : 'primary'}
          onClick={async () => {
            await onOk();
            onClose();
          }}
        >
          {okLabel}
        </button>
      </div>
    </Sheet>
  );
}

// An input that keeps what you type while you edit (background refreshes don't overwrite it)
// and saves on blur or Enter. onSave(value) returns false to reject and restore the saved value.
export function EditField({ value, onSave, ...props }) {
  const [draft, setDraft] = useState(null);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(null);
  }, [value]);
  const commit = async () => {
    focused.current = false;
    if (draft === null || draft === String(value)) return setDraft(null);
    const ok = await onSave(draft);
    if (ok === false) setDraft(null);
    else notify();
  };
  return (
    <input
      {...props}
      value={draft ?? value}
      onFocus={() => (focused.current = true)}
      onInput={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

