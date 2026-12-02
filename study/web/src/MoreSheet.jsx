import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import { MORE } from './nav-items.js';
import { unitSlug } from './route.js';

// signing out also drops the offline copies, as Settings does
const forget = () => { try { caches?.keys().then((keys) => keys.forEach((k) => caches.delete(k))); } catch { /* no cache */ } };
const FOCUSABLE = 'a[href], button:not([disabled])';

// "More": every place that isn't on the bottom bar, in four groups that fold. On a phone it is a bottom sheet; on a
// wide screen the same table opens beside the rail. Escape, a tap outside or picking a row closes it, and focus goes
// in when it opens and back to the button that opened it.
export default function MoreSheet({ unit, wide, page, onClose }) {
  const box = useRef(null);
  const [shut, setShut] = useState({}); // group name -> folded; all open to begin with
  const fill = (to) => to.replace('{unit}', unitSlug(unit));

  useEffect(() => {
    const opener = document.activeElement;
    box.current?.querySelector('.more-close')?.focus();
    return () => { if (opener && document.contains(opener)) opener.focus(); };
  }, []);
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

  return (
    <>
      <div className={`more-scrim${wide ? ' wide' : ''}`} aria-hidden="true" onClick={onClose} />
      <div className={`more glass${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="more-title" ref={box}>
        <div className="more-head">
          <h2 id="more-title">More</h2>
          <button type="button" className="navbtn more-close" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        </div>
        {MORE.map((g) => {
          const id = `more-${g.group.toLowerCase().replace(/\W+/g, '-')}`;
          const closed = !!shut[g.group];
          return (
            <section key={g.group} className="more-group">
              <button type="button" className="more-toggle" aria-expanded={!closed} aria-controls={id} onClick={() => setShut((x) => ({ ...x, [g.group]: !closed }))}>
                <span>{g.group}</span><Icon name="down" />
              </button>
              <ul id={id} hidden={closed || undefined}>
                {g.items.map((r) => {
                  const to = fill(r.to);
                  return (
                    <li key={r.id}>
                      <a className="more-row" href={to} aria-current={to === `#/${page}` ? 'page' : undefined} onClick={() => { if (to === '/auth/logout') forget(); onClose(); }}>
                        <span className="ricon"><Icon name={r.icon} /></span>
                        <span className="row-main"><span className="more-name">{r.label}</span><span className="row-sub">{r.desc}</span></span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
