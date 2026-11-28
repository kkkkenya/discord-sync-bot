import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import OpenAt from './OpenAt.jsx';
import { href, unitSlug } from './route.js';

const YEARS = [1, 2, 3, 4, 5];

// One hub file: open it in Crux's reader, download it, or open its post in Discord.
function FileRow({ f, download }) {
  return (
    <div className="list-row hubfile">
      <span className="row-main"><span className="filename">{f.name}</span><span className="row-sub">{f.paper ? 'Paper' : 'Notes'}</span></span>
      <span className="toolbar">
        <OpenAt fileId={f.id} label="Open" />
        <button type="button" className="btn plain" onClick={() => download(f)}>Download</button>
        {f.url && <a className="btn plain" href={f.url} target="_blank" rel="noreferrer">Discord</a>}
      </span>
    </div>
  );
}

// A unit you can open: its files load the first time it is opened.
function UnitFiles({ u, mine, download }) {
  const [files, setFiles] = useState(null);
  const [problem, setProblem] = useState('');
  const open = (e) => {
    if (!e.currentTarget.open || files) return;
    api('GET', `library?unit=${encodeURIComponent(u.code)}&lite=1`)
      .then((r) => { setFiles(r.files.filter((f) => /^\d+$/.test(String(f.id)))); if (r.note) setProblem(r.note); })
      .catch((err) => setProblem(err.message));
  };
  return (
    <details className="card disclosure hubunit" onToggle={open}>
      <summary><span className="num">{u.code}</span><span className="row-sub">{u.title || 'No title in the Hub yet'}</span></summary>
      {problem && <p className="notice bad" role="alert">{problem}</p>}
      {!files && !problem && <div className="skeleton" style={{ height: 52 }} />}
      {files && !files.length && <p className="row-sub">No files for {u.code} on the hub yet.</p>}
      {files?.length > 0 && [['Past papers', files.filter((f) => f.paper)], ['Notes and slides', files.filter((f) => !f.paper)]].map(([label, list]) => list.length > 0 && (
        <div key={label} className="stack-s">
          <h3 className="sub-title">{label} <span className="row-sub">{list.length}</span></h3>
          <div className="list flat">{list.map((f) => <FileRow key={f.id} f={f} download={download} />)}</div>
        </div>
      ))}
      {mine && <a className="btn plain" href={href('unit', unitSlug(u.code), 'notes')}>Go to {u.code}</a>}
    </details>
  );
}

// Hub files: your units' notes, past papers and marking schemes from the Study Hub, ready to open or download.
// "Explore files from other units" opens any other unit, by course and year or by search (#/files/explore).
export default function HubFiles({ s, explore }) {
  const saved = s.settings.cohort || { course: 'EMM', year: 3 };
  const [cohort, setCohort] = useState({ course: saved.course, year: saved.year });
  const [cat, setCat] = useState(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [problem, setProblem] = useState('');
  const asked = useRef(0);
  const mine = new Set(s.data.units.map((u) => u.code));

  useEffect(() => {
    if (!explore) return;
    api('GET', `catalog?course=${cohort.course}&year=${cohort.year}`).then(setCat).catch((e) => setProblem(e.message));
  }, [explore, cohort.course, cohort.year]);
  useEffect(() => {
    const words = q.trim();
    if (words.replace(/[^a-z0-9]/gi, '').length < 2) { setFound(null); return undefined; }
    const n = ++asked.current;
    const t = setTimeout(() => {
      api('GET', `hubfiles?q=${encodeURIComponent(words)}`)
        .then((r) => { if (n === asked.current) setFound(r); })
        .catch((e) => { if (n === asked.current) setProblem(e.message); });
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const download = async (f) => {
    setProblem('');
    try {
      const r = await api('GET', `files/${f.id}/download`);
      window.location.href = r.url;
    } catch (e) {
      setProblem(e.message === 'download-limit' ? "Today's downloads are used. More tomorrow, or open the file in Discord." : e.message);
    }
  };
  const set = (k, v) => setCohort((c) => ({ ...c, [k]: v }));
  // units whose code or title has every typed word ("thermo", "algebra", "emm 302")
  const words = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const units = found && cat ? cat.all.filter((u) => { const t = `${u.codes.join(' ')} ${u.title}`.toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 8) : [];
  const others = (list) => list.filter((u) => !mine.has(u.code));

  if (!explore) {
    return (
      <>
        <header className="page-head"><h1>Hub files</h1><p>Notes, past papers and marking schemes for your units, from the Study Hub.</p></header>
        <a className="btn primary explore" href={href('files', 'explore')}>Explore files from other units</a>
        {problem && <p className="notice bad" role="alert">{problem}</p>}
        {!s.data.units.length ? <div className="card"><p className="row-sub">Pick your units first, then their files show here.</p><a className="btn" href={href('units')}>Pick units</a></div> : (
          <div className="stack-s">{s.data.units.map((u) => <UnitFiles key={u.code} u={u} mine download={download} />)}</div>
        )}
      </>
    );
  }

  return (
    <>
      <header className="page-head"><a className="btn plain" href={href('files')}>Your units</a><h1>Explore files</h1><p>Files from any unit on the Study Hub, not only yours.</p></header>
      {problem && <p className="notice bad" role="alert">{problem}</p>}
      <div className="card stack-s">
        <label className="field">Search units and files
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="A unit or a file: ECU 105, algebra, CAT 2023" />
        </label>
      </div>
      {found ? (
        <section aria-live="polite" className="stack">
          <h2 className="list-title">{found.total ? `${found.total}${found.more ? '+' : ''} file${found.total === 1 ? '' : 's'} found` : units.length ? 'No file names match. Open a unit below.' : 'Nothing found. Try fewer words.'}</h2>
          {found.note && <p className="row-sub">{found.note}</p>}
          {units.length > 0 && (
            <div className="stack-s">
              <h3 className="sub-title">Units</h3>
              {units.map((u) => <UnitFiles key={`find${u.code}`} u={u} mine={mine.has(u.code)} download={download} />)}
            </div>
          )}
          {found.units.map((g) => (
            <div key={g.unit || 'none'} className="stack-s">
              <h3 className="sub-title"><span className="num">{g.unit || 'No unit'}</span>{g.title ? ` · ${g.title}` : ''}</h3>
              <div className="list">{g.files.map((f) => <FileRow key={f.id} f={f} download={download} />)}</div>
            </div>
          ))}
          {found.more && <p className="row-sub">Showing the first {found.total}. Add a word to narrow it down.</p>}
        </section>
      ) : (
        <section className="stack">
          <div className="pair">
            <label className="field">Course
              <select value={cohort.course} onChange={(e) => set('course', e.target.value)}>
                {(cat?.courses || [{ code: cohort.course, name: '' }]).map((c) => <option key={c.code} value={c.code}>{c.code}{c.name ? ` · ${c.name}` : ''}</option>)}
              </select>
            </label>
            <label className="field">Year
              <select value={cohort.year} onChange={(e) => set('year', Number(e.target.value))}>{YEARS.map((y) => <option key={y} value={y}>{y}</option>)}</select>
            </label>
          </div>
          {!cat ? <div className="skeleton" style={{ height: 240 }} /> : (
            <>
              <h2 className="list-title">Year {cohort.year} units</h2>
              {!others(cat.core).length && <p className="row-sub">You already have all of these. They are under Your units.</p>}
              <div className="stack-s">{others(cat.core).map((u) => <UnitFiles key={`${cohort.course}${u.code}`} u={u} mine={mine.has(u.code)} download={download} />)}</div>
              {others(cat.shared).length > 0 && (
                <>
                  <h2 className="list-title">Shared with other courses</h2>
                  <div className="stack-s">{others(cat.shared).map((u) => <UnitFiles key={`${cohort.course}${u.code}`} u={u} mine={mine.has(u.code)} download={download} />)}</div>
                </>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
