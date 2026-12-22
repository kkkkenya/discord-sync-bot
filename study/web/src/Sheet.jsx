import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';
import { useDialog } from './dialog.js';

// The one chooser pattern (it began as the More sheet): a glass bottom sheet on a phone, and on a wide screen either
// beside the rail (variant 'rail', More) or a centred dialog (variant 'center': the + menu, the sessions list, the
// Hub picker, sort). Escape, a tap on the backdrop or the close button closes it. Focus moves in when it opens, stays
// inside, and goes back to the button that opened it. `footer` stays pinned under the scrolling body.
export default function Sheet({ title, onClose, variant = 'center', wide = false, size = '', footer = null, focus = '.more-close', children }) {
  const box = useRef(null);
  const label = useId();

  useDialog(box, onClose, { focus });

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
