import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '../icons.jsx';
import Sheet from '../Sheet.jsx';
import { groupFiles, MAX_HUB_PICK, sortList } from './files.js';

// "From the Hub", like the Harness's Hub dialog (crux-hub.tsx): your current unit's files first, a switcher for your
// units, "Explore files from other units" (search any unit), a sort, rows with a Paper badge, and "Add to session (N)",
// 5 at most. It is a Sheet like every chooser, so Escape, the close button and the backdrop always close it, and a slow
// or failed load shows inside the sheet and never blocks the page. onAdd(files) gets the whole pick.
export const SORTS = [
  { id: 'name', label: 'Name' },
  { id: 'type', label: 'File type' },
  { id: 'kind', label: 'Papers first' },
  { id: 'recent', label: 'Recently added' },
];
const KEY = 'crux-hub-sort';
const recall = () => { try { const k = localStorage.getItem(KEY); return SORTS.some((x) => x.id === k) ? k : 'name'; } catch { return 'name'; } };
const size = (n) => (!n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// the files in the order and groups the sort asks for: [{ label, files }]; label '' is one plain list
export function arrange(files, sort) {
  if (sort === 'type') return groupFiles(files, { by: 'name', dir: 'asc' }).map((g) => ({ label: g.type, files: g.files }));
  if (sort === 'kind') {
    const by = sortList(files, 'name', 'asc');
    return [{ label: 'Past papers', files: by.filter((f) => f.paper) }, { label: 'Notes and slides', files: by.filter((f) => !f.paper) }].filter((g) => g.files.length);
  }
  if (sort === 'recent') { // newest first by date when the server sends one; otherwise the server's own order
    const dated = files.some((f) => f.addedAt || f.date);
    return [{ label: '', files: dated ? sortList(files, 'date', 'desc') : files }];
  }
  return [{ label: '', files: sortList(files, 'name', 'asc') }];
}

export default function HubPicker({ units, unit: first, picked: start, onAdd, onClose }) {
  const [unit, setUnit] = useState(first || units[0]?.code || '');
  const [titleOf, setTitleOf] = useState({}); // code -> name, for units found by searching
  const [files, setFiles] = useState(null);
  const [problem, setProblem] = useState('');
  const [tries, setTries] = useState(0);
  const [sort, setSort] = useState(recall);
  const [picked, setPicked] = useState(start || []);
  const [exploring, setExploring] = useState(false);
  const [cat, setCat] = useState(null);
  const [catProblem, setCatProblem] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!unit) return undefined;
    let live = true;
    setFiles(null); setProblem('');
    api('GET', `library?unit=${encodeURIComponent(unit)}&lite=1`)
      .then((r) => { if (live) setFiles((r.files || []).filter((f) => /^\d+$/.test(String(f.id)))); })
      .catch((e) => { if (live) setProblem(e.message || "Couldn't load the files."); });
    return () => { live = false; };
  }, [unit, tries]);

  useEffect(() => {
    if (!exploring || cat) return undefined;
    let live = true;
    setCatProblem('');
    api('GET', 'catalog').then((r) => { if (live) setCat(r.all || []); }).catch((e) => { if (live) setCatProblem(e.message || "Couldn't load the unit list."); });
    return () => { live = false; };
  }, [exploring, cat, tries]);

  const chooseSort = (k) => { setSort(k); try { localStorage.setItem(KEY, k); } catch { /* private window */ } };
  const groups = useMemo(() => arrange(files || [], sort), [files, sort]);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!cat || !words.length) return [];
    return cat.filter((u) => { const t = `${u.codes.join(' ')} ${u.title}`.toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 8);
  }, [cat, q]);

  const full = picked.length >= MAX_HUB_PICK;
  const has = (f) => picked.some((x) => x.id === f.id);
  const toggle = (f) => setPicked((p) => (p.some((x) => x.id === f.id) ? p.filter((x) => x.id !== f.id) : p.length >= MAX_HUB_PICK ? p : [...p, f]));
  const unitTitle = units.find((u) => u.code === unit)?.title || titleOf[unit] || '';
  const choose = useCallback((code, title) => { setUnit(code); if (title) setTitleOf((t) => ({ ...t, [code]: title })); setExploring(false); setQ(''); }, []);

  const footer = (
    <>
      <span className="row-sub" role="status">{full ? `${picked.length} picked. 5 at most.` : `${picked.length} of ${MAX_HUB_PICK} picked`}</span>
      <button type="button" className="btn primary" onClick={() => onAdd(picked)}>{picked.length ? `Add to session (${picked.length})` : 'Done'}</button>
    </>
  );

  return (
    <Sheet title="Hub files" size="big tall" onClose={onClose} footer={footer}>
      {units.length === 0 && !exploring && <p className="row-sub">Pick your units first, or explore another unit's files.</p>}
      {units.length > 0 && (
        <div className="segmented small st-units" role="group" aria-label="Your units">
          {units.map((u) => <button key={u.code} type="button" title={u.title} aria-pressed={u.code === unit} onClick={() => choose(u.code, u.title)}>{u.code}</button>)}
        </div>
      )}
      {exploring ? (
        <>
          <label className="field st-search"><span className="visually-hidden">Find a unit</span>
            <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Any unit, by code or name" />
          </label>
          {catProblem && <p className="notice bad" role="alert">{catProblem} <button type="button" className="btn plain" onClick={() => setTries((n) => n + 1)}>Try again</button></p>}
          {found.length > 0 && (
            <div className="list">
              {found.map((u) => (
                <button key={u.codes[0]} type="button" className="list-row" onClick={() => choose(u.codes[0], u.title)}>
                  <span className="row-main"><span className="st-name"><span className="num">{u.codes[0]}</span> · {u.title}</span></span>
                  <span className="chev"><Icon name="chevron" /></span>
                </button>
              ))}
            </div>
          )}
          {q.trim() && cat && !found.length && <p className="row-sub">No unit matches “{q}”.</p>}
          <button type="button" className="btn st-explore" onClick={() => { setExploring(false); setQ(''); }}>Back to {unit || 'my units'}</button>
        </>
      ) : (
        <button type="button" className="btn st-explore" onClick={() => setExploring(true)}><Icon name="search" />Explore files from other units</button>
      )}

      {unit && !exploring && (
        <>
          <p className="st-unitname"><b className="num">{unit}</b>{unitTitle ? ` · ${unitTitle}` : ''}</p>
          <div className="segmented small st-sorts" role="group" aria-label="Sort files by">
            {SORTS.map((x) => <button key={x.id} type="button" aria-pressed={sort === x.id} onClick={() => chooseSort(x.id)}>{x.label}</button>)}
          </div>
          {problem && (
            <p className="notice bad" role="alert">{problem} <button type="button" className="btn plain" onClick={() => setTries((n) => n + 1)}>Try again</button></p>
          )}
          {!files && !problem && <div className="skeleton" style={{ height: 52 }} aria-label="Loading files" role="status" />}
          {files && !files.length && <p className="row-sub">The Hub has no files for {unit} yet.</p>}
          {groups.map((g) => (
            <section key={g.label || 'all'} aria-label={g.label || 'Files'}>
              {g.label && <h3 className="list-title">{g.label} <span className="num">{g.files.length}</span></h3>}
              <div className="list">
                {g.files.map((f) => (
                  <label key={f.id} className="list-row st-pick">
                    <input type="checkbox" checked={has(f)} disabled={!has(f) && full} onChange={() => toggle(f)} aria-label={`Select ${f.name}`} />
                    <span className="row-main"><span className="st-name">{f.name}</span>{size(f.size) && <span className="row-sub">{size(f.size)}</span>}</span>
                    {f.paper && <span className="chip one-week">Paper</span>}
                  </label>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </Sheet>
  );
}
