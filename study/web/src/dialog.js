import { useEffect, useRef, useState } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex="0"]';

const open = [];
export function layer() {
  const me = {};
  open.push(me);
  return { top: () => open[open.length - 1] === me, remove: () => { const i = open.indexOf(me); if (i >= 0) open.splice(i, 1); } };
}

// where Tab should go instead of where the browser would take it, or null
export function tabTarget(items, active, back) {
  if (!items.length) return null;
  const first = items[0], last = items[items.length - 1];
  if (!items.includes(active)) return first;
  if (back) return active === first ? last : null;
  return active === last ? first : null;
}

// A dialog in box: focus moves in (to `focus`) and goes back to what opened it; Tab stays inside (trap); Escape closes
// only the dialog on top.
export function useDialog(box, onClose, { on = true, focus = '', trap = true } = {}) {
  const close = useRef(onClose);
  close.current = onClose;
  // open from the start: read the opener before anything inside takes focus (autoFocus runs before effects)
  const [first] = useState(() => (on && typeof document !== 'undefined' ? document.activeElement : null));
  const used = useRef(false);
  useEffect(() => {
    if (!on) return undefined;
    const opener = used.current || !first ? document.activeElement : first;
    used.current = true;
    const me = layer();
    const items = () => [...(box.current?.querySelectorAll(FOCUSABLE) || [])].filter((el) => el.getClientRects().length);
    if (trap && box.current && !box.current.contains(document.activeElement)) ((focus && box.current.querySelector(focus)) || items()[0])?.focus();
    const key = (e) => {
      if (!me.top()) return;
      if (e.key === 'Escape') { e.stopImmediatePropagation(); close.current(); return; }
      if (e.key !== 'Tab' || !trap) return;
      const next = tabTarget(items(), document.activeElement, e.shiftKey);
      if (next) { e.preventDefault(); next.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      me.remove();
      if (trap && opener && document.contains(opener)) opener.focus();
    };
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
}
