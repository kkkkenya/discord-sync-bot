import { useState } from 'react';
import { Icon } from './icons.jsx';
import { MORE } from './nav-items.js';
import { unitSlug } from './route.js';
import Sheet from './Sheet.jsx';

// signing out also drops the offline copies, as Settings does
const forget = () => { try { caches?.keys().then((keys) => keys.forEach((k) => caches.delete(k))); } catch { /* no cache */ } };

// "More": every place that isn't on the bottom bar, in four groups that fold. It is a Sheet (Sheet.jsx): a bottom sheet
// on a phone, beside the rail on a wide screen. A row with an `action` (Notes) opens something instead of a page.
export default function MoreSheet({ unit, wide, page, onClose }) {
  const [shut, setShut] = useState({}); // group name -> folded; all open to begin with
  const fill = (to) => to.replace('{unit}', unitSlug(unit));
  const act = (name) => { onClose(); setTimeout(() => window.dispatchEvent(new Event(`crux-${name}`)), 0); };

  return (
    <Sheet title="More" variant="rail" wide={wide} onClose={onClose}>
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
                const inner = (
                  <>
                    <span className="ricon"><Icon name={r.icon} /></span>
                    <span className="row-main"><span className="more-name">{r.label}</span><span className="row-sub">{r.desc}</span></span>
                  </>
                );
                if (r.action) return <li key={r.id}><button type="button" className="more-row" onClick={() => act(r.action)}>{inner}</button></li>;
                const to = fill(r.to);
                return (
                  <li key={r.id}>
                    <a className="more-row" href={to} aria-current={to === `#/${page}` ? 'page' : undefined} onClick={() => { if (to === '/auth/logout') forget(); onClose(); }}>{inner}</a>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </Sheet>
  );
}
