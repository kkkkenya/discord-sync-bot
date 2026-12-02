import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled])';

// The one chooser pattern (it began as the More sheet): a glass bottom sheet on a phone, and on a wide screen either
// beside the rail (variant 'rail', More) or a centred dialog (variant 'center': the + menu, the sessions list, the
// Hub picker, sort). Escape, a tap on the backdrop or the close button closes it. Focus moves in when it opens, stays
// inside, and goes back to the button that opened it. `footer` stays pinned under the scrolling body.
export default function Sheet({ title, onClose, variant = 'center', wide = false, size = '', footer = null, focus = '.more-close', children }) {
  const box = useRef(null);
  const label = useId();

  useEffect(() => {
    const opener = document.activeElement;
    (box.current?.querySelector(focus) || box.current?.querySelector('.more-close'))?.focus();
    return () => { if (opener && document.contains(opener)) opener.focus(); };
  }, [focus]);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !box.current) return;
      const items = [...box.current.querySelectorAll(FOCUSABLE)];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (!box.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);

  const rail = variant === 'rail';
  return createPortal(
    <>
      <div className={`more-scrim${rail && wide ? ' wide' : ''}`} aria-hidden="true" onClick={onClose} />
      <div className={`more glass${rail && wide ? ' wide' : ''}${rail ? '' : ' center'}${size ? ` ${size}` : ''}`} role="dialog" aria-modal="true" aria-labelledby={label} ref={box}>
        <div className="more-head">
          <h2 id={label}>{title}</h2>
          <button type="button" className="navbtn more-close" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="more-body">{children}</div>
        {footer && <div className="more-foot">{footer}</div>}
      </div>
    </>,
    document.body,
  );
}
