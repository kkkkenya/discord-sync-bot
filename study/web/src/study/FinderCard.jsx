import { useEffect, useId, useRef, useState } from 'react';

// Offered above the Study composer when a plain topic query matches a unit or Hub files.
// Not a modal: Escape or "Not now" closes it and keeps the draft.
export default function FinderCard({ result, copy, units = [], busy = false, onAdd, onSkip, onDismiss }) {
  const headingId = useId();
  const headRef = useRef(null);
  const files = result?.files || [];
  const foundUnits = result?.units || [];
  const [checked, setChecked] = useState(() => new Set(files.map((f) => f.id)));

  useEffect(() => {
    headRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDismiss]);

  const toggle = (id) => setChecked((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const titleByCode = new Map([
    ...units.map((u) => [u.code, u.title]),
    ...foundUnits.map((u) => [u.code, u.title]),
  ]);
  const metaOfFile = (f) => {
    const unitName = titleByCode.get(f.unit) || f.unit;
    const pages = f.pages > 0 ? `${f.pages} ${f.pages === 1 ? 'page' : 'pages'}` : '';
    return [unitName, f.why, pages].filter(Boolean).join(' · ');
  };

  const codes = foundUnits.map((u) => u.code).filter(Boolean);
  const ticked = files.filter((f) => checked.has(f.id));

  return (
    <section className="card st-finder" aria-labelledby={headingId}>
      <div className="st-finder-head">
        <div className="st-finder-titles">
          <h2 id={headingId} ref={headRef} tabIndex={-1} className="st-finder-title">{copy.heading}</h2>
          {codes.length > 0 && <p className="st-finder-codes num">{codes.join(' · ')}</p>}
        </div>
        <button type="button" className="btn plain st-finder-close" onClick={onDismiss}>Not now</button>
      </div>

      {files.length > 0 ? (
        <>
          <ul className="st-finder-files">
            {files.map((f) => (
              <li key={f.id}>
                <label className="st-finder-row">
                  <input type="checkbox" checked={checked.has(f.id)} onChange={() => toggle(f.id)} />
                  <span className="row-main">
                    <span className="filename">{f.name}</span>
                    <span className="row-sub">{metaOfFile(f)}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="st-finder-acts">
            <button type="button" className="btn primary" disabled={ticked.length === 0 || busy} onClick={() => onAdd(ticked)}>
              {copy.add(ticked.length)}
            </button>
            <button type="button" className="btn plain" disabled={busy} onClick={onSkip}>
              {copy.skip}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="st-finder-empty">{copy.empty}</p>
          <div className="st-finder-acts">
            <button type="button" className="btn primary" disabled={busy} onClick={onSkip}>Start</button>
          </div>
        </>
      )}
    </section>
  );
}
