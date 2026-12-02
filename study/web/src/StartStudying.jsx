import { useEffect, useState } from 'react';
import { api } from './api.js';
import { href } from './route.js';

const PASTE_MAX = 60000; // the server's limit for one pasted source (fixplan-j 3.4)
const HUB_MAX = 5;

// The one place the app asks the server for a study session.
// planStepId (from the study plan) is kept in the session's record.
// body: { kind: 'teach' | 'practice', title, unit, topic, sources: [{ type: 'hub', fileId } | { type: 'paste', title, text }] }
// Returns the new session's id.
export async function createSession(body) {
  const r = await api('POST', 'tutor/sessions', body);
  if (!r?.id) throw new Error('no id');
  return r.id;
}

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const zone = { timeZone: 'Africa/Nairobi' };
  const day = (x) => x.toLocaleDateString('en-GB', zone);
  if (day(d) === day(new Date())) return `Today, ${d.toLocaleTimeString('en-GB', { ...zone, hour: '2-digit', minute: '2-digit' })}`;
  return d.toLocaleDateString('en-GB', { ...zone, day: 'numeric', month: 'short' });
};

// Your sessions, newest first. A session that is running right now says so.
function Sessions() {
  const [list, setList] = useState(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    api('GET', 'tutor/sessions').then((r) => { if (live) setList(Array.isArray(r) ? r : []); })
      .catch(() => { if (live) setProblem("Couldn't load your sessions just now. Check your connection and open Study again."); });
    return () => { live = false; };
  }, []);
  return (
    <section aria-labelledby="sessions-title">
      <h2 className="list-title" id="sessions-title">Your sessions</h2>
      {problem && <p className="notice" role="status">{problem}</p>}
      {!list && !problem && <div className="skeleton" style={{ height: 56 }} />}
      {list && !list.length && <p className="card row-sub">No sessions yet. Start one below and it will wait here for you.</p>}
      {list?.length > 0 && (
        <div className="list">
          {list.map((x) => (
            <a key={x.id} className="list-row" href={href('session', x.id)}>
              <span className="row-main">
                <span className="filename">{x.title || 'Untitled session'}</span>
                <span className="row-sub">{[x.unit, x.kind === 'practice' ? 'Practice' : 'Teaching', when(x.updatedAt)].filter(Boolean).join(' · ')}</span>
              </span>
              {x.running && <span className="badge">Running</span>}
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

// Hub files of one unit, to tick
function HubPick({ units, unit, setUnit, picked, setPicked }) {
  const [files, setFiles] = useState(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!unit) return undefined;
    let live = true;
    setFiles(null); setProblem('');
    api('GET', `library?unit=${encodeURIComponent(unit)}&lite=1`)
      .then((r) => { if (live) setFiles(r.files.filter((f) => /^\d+$/.test(String(f.id)))); })
      .catch((e) => { if (live) setProblem(e.message); });
    return () => { live = false; };
  }, [unit]);
  const toggle = (f) => setPicked((p) => (p.some((x) => x.id === f.id) ? p.filter((x) => x.id !== f.id) : p.length >= HUB_MAX ? p : [...p, f]));
  return (
    <div className="stack-s">
      <label className="field">Unit
        <select value={unit} onChange={(e) => { setUnit(e.target.value); setPicked([]); }}>
          {units.map((u) => <option key={u.code} value={u.code}>{u.code} · {u.title}</option>)}
        </select>
      </label>
      {problem && <p className="notice bad" role="alert">{problem}</p>}
      {!files && !problem && <div className="skeleton" style={{ height: 52 }} />}
      {files && !files.length && <p className="row-sub">No files for {unit} on the Hub yet.</p>}
      {files?.length > 0 && (
        <fieldset className="startfiles">
          <legend className="row-sub">Pick up to {HUB_MAX} files ({picked.length} picked)</legend>
          {files.map((f) => {
            const on = picked.some((x) => x.id === f.id);
            return (
              <label key={f.id} className="startfile">
                <input type="checkbox" checked={on} disabled={!on && picked.length >= HUB_MAX} onChange={() => toggle(f)} />
                <span className="row-main"><span className="filename">{f.name}</span><span className="row-sub">{f.paper ? 'Paper' : 'Notes'}</span></span>
              </label>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}

const CHOICES = [
  { id: 'hub', label: 'Add Hub files', sub: 'Learn from files your unit already has' },
  { id: 'paste', label: 'Paste your notes', sub: 'Use your own notes or lecture text' },
  { id: 'begin', label: 'Just begin', sub: 'Type a topic and start' },
];

// #/study: your sessions, and a panel to start a new one
export default function StartStudying({ s, unit: current, go }) {
  const units = s.data.units;
  const [choice, setChoice] = useState('begin');
  const [unit, setUnit] = useState(current || units[0]?.code || '');
  const [picked, setPicked] = useState([]);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');

  const ready = choice === 'hub' ? picked.length > 0 : choice === 'paste' ? text.trim().length > 0 : topic.trim().length > 0;
  const start = async (kind) => {
    setProblem(''); setBusy(kind);
    const sources = choice === 'hub' ? picked.map((f) => ({ type: 'hub', fileId: f.id }))
      : choice === 'paste' ? [{ type: 'paste', title: title.trim() || 'My notes', text: text.slice(0, PASTE_MAX) }] : [];
    const name = (choice === 'hub' ? picked[0]?.name : choice === 'paste' ? title.trim() || 'My notes' : topic.trim()) || 'Study session';
    try {
      const id = await createSession({ kind, title: name.slice(0, 80), unit, topic: choice === 'begin' ? topic.trim() : undefined, sources });
      go(href('session', id));
    } catch {
      setProblem("Couldn't start the session. Check your connection and try again in a moment.");
    } finally { setBusy(''); }
  };

  return (
    <div className="study-page">
      <header className="page-head"><h1>Study</h1><p>Pick up a session where you left it, or start a new one.</p></header>
      {s?.data?.studyPlan
        ? <p><a className="btn" href={href('plan')}>Your study plan</a></p>
        : <p><a className="btn primary" href={href('intake')}>Make my study plan</a> <span className="row-sub">A few quick questions, then a plan for your units and dates.</span></p>}
      <Sessions />
      <section className="card stack" aria-labelledby="start-title">
        <h2 className="card-title" id="start-title">Start studying</h2>
        <div className="startchoices" role="radiogroup" aria-label="What to study from">
          {CHOICES.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} className="startchoice" onClick={() => setChoice(c.id)}>
              <b>{c.label}</b><span className="row-sub">{c.sub}</span>
            </button>
          ))}
        </div>
        {choice === 'hub' && (units.length
          ? <HubPick units={units} unit={unit} setUnit={setUnit} picked={picked} setPicked={setPicked} />
          : <p className="row-sub">Pick your units first, then their files show here. <a href={href('units')}>Pick units</a></p>)}
        {choice === 'paste' && (
          <div className="stack-s">
            <label className="field">Name for these notes
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Lecture 4: beams" />
            </label>
            <label className="field">Your notes
              <textarea className="startpaste" value={text} onChange={(e) => setText(e.target.value.slice(0, PASTE_MAX))} rows={8} placeholder="Paste your notes here. Line breaks stay as you wrote them." />
              <span className="row-sub num">{text.length.toLocaleString('en-GB')} of {PASTE_MAX.toLocaleString('en-GB')} characters</span>
            </label>
          </div>
        )}
        {choice === 'begin' && (
          <label className="field">What do you want to study?
            <input type="text" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={120} placeholder="Shear force and bending moment" />
          </label>
        )}
        {problem && <p className="notice bad" role="alert">{problem}</p>}
        <div className="actions start">
          <button type="button" className="btn primary" disabled={!ready || !!busy} onClick={() => start('teach')}>{busy === 'teach' ? 'Starting…' : 'Teach me'}</button>
          <button type="button" className="btn" disabled={!ready || !!busy} onClick={() => start('practice')}>{busy === 'practice' ? 'Starting…' : 'Practise'}</button>
        </div>
      </section>
    </div>
  );
}

// #/session/<id>: the session screen is built in U3; until it is wired this says so plainly
export function SessionSoon({ id }) {
  return (
    <div className="empty">
      <h1>Session coming soon</h1>
      <p className="row-sub num">{id}</p>
      <a className="btn" href={href('study')}>Back to Study</a>
    </div>
  );
}
