import { Suspense, lazy, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import LazyBoundary from '../LazyBoundary.jsx';
import { href } from '../route.js';
import { Icon } from '../icons.jsx';
import { photoData } from '../media.js';
import Sheet from '../Sheet.jsx';
import { anyFinePointer, enterSends } from '../session/composer.js';
import { createSession, deleteSession, listSessions, renameSession, tutorCall } from '../session/api.js';
import { nextPlanStep } from '../StudyPlan.jsx';
import { ACCEPT, kindOf, readFile } from './add-files.js';
import { pickHint } from './hints.js';
import { sortList, MAX_HUB_PICK } from './files.js';
import HubPicker from './HubPicker.jsx';
import FinderCard from './FinderCard.jsx';
import { finderCopy } from './finder.js';
import SharePrompt from './SharePrompt.jsx';
import { shouldPrompt, snoozeUntil } from './share-prompt.js';
import { api } from '../api.js';

// #/study and #/session/<id>: one chat-first screen inside the normal shell (rail or bottom bar, wallpaper, glass).
// Wide screens: the rail, a glass panel of sessions, and the conversation column with the study dock. Phones: the
// usual top bar plus a Sessions button that opens the list as a sheet. No session exists until the first message;
// then the same screen shows the conversation (session/Session.jsx).
// the session view (maths, Markdown, figures) is most of the app's code: it loads when this screen does, not at start
const loadSession = () => import('../session/Session.jsx').then((m) => ({ default: m.SessionPane }));
const SessionPane = lazy(loadSession);
const MAX_SOURCES = 16;
const SORTS = [
  { id: 'new', label: 'Newest', by: 'date', dir: 'desc' },
  { id: 'old', label: 'Oldest', by: 'date', dir: 'asc' },
  { id: 'az', label: 'A–Z', by: 'name', dir: 'asc' },
  { id: 'type', label: 'Type', by: 'type', dir: 'asc' },
];
const FILTERS = [['all', 'All'], ['teach', 'Teaching'], ['practice', 'Practice']];
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
let shownThisSession = false; // the share prompt shows at most once until the page is reloaded
const SNOOZE_KEY = 'crux-share-snooze';
const recall = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };

function useMedia(query) {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const change = () => setOn(m.matches);
    change();
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [query]);
  return on;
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
const metaOf = (x) => [x.unit, x.kind === 'practice' ? 'Practice' : 'Teaching', when(x.updatedAt)].filter(Boolean).join(' · ');

// body classes: in-study (no search bar or notes panel on this screen) and in-session (a phone gives its bars to the header)
const marks = { 'in-study': 0, 'in-session': 0 };
function useBodyClass(name, on) {
  useEffect(() => {
    if (!on) return undefined;
    marks[name] += 1;
    document.body.classList.add(name);
    return () => { marks[name] -= 1; if (marks[name] <= 0) document.body.classList.remove(name); };
  }, [name, on]);
}

function SortSheet({ sort, onPick, onClose }) {
  return (
    <Sheet title="Sort sessions" onClose={onClose}>
      <ul className="st-choices">
        {SORTS.map((x) => (
          <li key={x.id}>
            <button type="button" className="more-row" aria-pressed={sort === x.id} onClick={() => onPick(x.id)}>
              <span className="row-main"><span className="more-name">{x.label}</span></span>
              {sort === x.id && <Icon name="check" />}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function Sessions({ list, problem, id, go, reload, onPick, inSheet, searchRef }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState(() => recall('crux-study-sort', 'new'));
  const [sorting, setSorting] = useState(false);
  const [menu, setMenu] = useState('');
  const [renaming, setRenaming] = useState('');
  const [name, setName] = useState('');
  const [asking, setAsking] = useState('');
  const [bad, setBad] = useState('');

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const s = SORTS.find((x) => x.id === sort) || SORTS[0];
    return sortList((list || []).filter((x) => (filter === 'all' || (x.kind === 'practice' ? 'practice' : 'teach') === filter)
      && (!needle || (x.title || 'Untitled session').toLowerCase().includes(needle))), s.by, s.dir);
  }, [list, q, filter, sort]);
  const pickSort = (k) => { setSort(k); remember('crux-study-sort', k); setSorting(false); };

  const save = async (x) => {
    const t = name.trim();
    setRenaming('');
    if (!t || t === x.title) return;
    try { await renameSession(x.id, t.slice(0, 120)); await reload(); } catch (e) { setBad(e.message); }
  };
  const remove = async (x) => {
    setAsking(''); setMenu('');
    try { await deleteSession(x.id); await reload(); if (x.id === id) go(href('study')); } catch (e) { setBad(e.message); }
  };

  return (
    <div className="st-sessions">
      <label className="field st-search"><span className="visually-hidden">Search sessions</span>
        <input type="search" ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sessions" />
      </label>
      <div className="st-filterbar">
        <div className="segmented small" role="group" aria-label="Show">
          {FILTERS.map(([k, label]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}
        </div>
        {inSheet ? (
          <div className="segmented small" role="group" aria-label="Sort by">
            {SORTS.map((x) => <button key={x.id} type="button" aria-pressed={sort === x.id} onClick={() => pickSort(x.id)}>{x.label}</button>)}
          </div>
        ) : (
          <button type="button" className="btn st-sortbtn" aria-haspopup="dialog" onClick={() => setSorting(true)}>
            <Icon name="sort" />Sort: {(SORTS.find((x) => x.id === sort) || SORTS[0]).label}
          </button>
        )}
      </div>
      {problem && <p className="notice" role="status">{problem}</p>}
      {bad && <p className="notice bad" role="alert">{bad}</p>}
      {!list && !problem && <div className="skeleton" style={{ height: 56 }} />}
      {list && !list.length && <p className="row-sub st-none">No sessions yet. Write what you want to learn and it will wait here for you.</p>}
      {list?.length > 0 && !shown.length && <p className="row-sub st-none">No session matches.</p>}
      <ul className="st-list">
        {shown.map((x) => (
          <li key={x.id} className="st-row" data-current={x.id === id || undefined}>
            {renaming === x.id ? (
              <input className="st-rename" autoFocus value={name} maxLength={120} aria-label="Session name"
                onChange={(e) => setName(e.target.value)} onBlur={() => save(x)}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') setRenaming(''); }} />
            ) : (
              <a className="list-row st-link" href={href('session', x.id)} onClick={onPick} aria-current={x.id === id ? 'page' : undefined}>
                <span className="row-main"><span className="st-name">{x.title || 'Untitled session'}</span><span className="row-sub">{metaOf(x)}</span></span>
                {x.running && <span className="badge">Running</span>}
              </a>
            )}
            <button type="button" className="navbtn st-more" aria-label={`Options for ${x.title || 'Untitled session'}`} aria-expanded={menu === x.id}
              onClick={() => { setMenu(menu === x.id ? '' : x.id); setAsking(''); }}><Icon name="more" /></button>
            {menu === x.id && asking !== x.id && (
              <div className="st-acts">
                <button type="button" className="btn" onClick={() => { setMenu(''); setName(x.title || ''); setRenaming(x.id); }}><Icon name="edit" />Rename</button>
                <button type="button" className="btn" onClick={() => setAsking(x.id)}><Icon name="trash" />Delete</button>
              </div>
            )}
            {asking === x.id && (
              <p className="st-acts st-ask" role="alertdialog" aria-label="Delete this session?">
                <span>Delete this session?</span>
                <button type="button" className="btn" onClick={() => remove(x)}>Delete</button>
                <button type="button" className="btn" onClick={() => { setAsking(''); setMenu(''); }}>Keep</button>
              </p>
            )}
          </li>
        ))}
      </ul>
      {sorting && <SortSheet sort={sort} onPick={pickSort} onClose={() => setSorting(false)} />}
    </div>
  );
}

// one small glass card with a tip that changes every 6 seconds (a CSS crossfade; still under reduced motion)
function Hint() {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (calm()) return undefined;
    const t = setInterval(() => setN((k) => k + 1), 6000);
    return () => clearInterval(t);
  }, []);
  return (
    <aside className="glass st-hintcard" aria-label="A tip">
      <Icon name="prompt" />
      <p key={n} className="st-hint">{pickHint(n)}</p>
    </aside>
  );
}

function Chip({ item, onRemove }) {
  return (
    <li className="st-chip" data-state={item.state}>
      <Icon name={item.kind === 'image' ? 'image' : 'file'} />
      <span className="st-chip-name">{item.name}</span>
      {item.state === 'reading' && <span className="row-sub st-reading" role="status">reading…</span>}
      <button type="button" className="st-chip-x" onClick={onRemove} aria-label={`Remove ${item.name}`}><Icon name="close" /></button>
    </li>
  );
}

export default function Study({ s, unit, id, go }) {
  useEffect(() => { if (navigator.onLine) loadSession().catch(() => {}); }, []); // fetched early, and then there offline
  const units = s.data.units;
  const holder = useRef(null);
  const root = useRef(null);
  const input = useRef(null);
  const inputId = `new-input-${useId().replace(/:/g, '')}`; // the app keeps a hidden copy of a page: ids must stay unique
  const photoIn = useRef(null);
  const fileIn = useRef(null);
  const searchRef = useRef(null);
  const plusRef = useRef(null);
  const firstRef = useRef(null);
  const count = useRef(0);
  const [shown, setShown] = useState(true);
  const phone = useMedia('(max-width: 767px)');
  const panel = useMedia('(min-width: 1000px)'); // room for the sessions panel beside the conversation
  const [sheet, setSheet] = useState(false); // the sessions list as a sheet (phone, tablet)
  const [list, setList] = useState(null);
  const [problem, setProblem] = useState('');
  const [info, setInfo] = useState({});
  const [attached, setAttached] = useState(null);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState('teach');
  const [items, setItems] = useState([]);
  const [menu, setMenu] = useState(false);
  const [hub, setHub] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState(null); // credits { count, goal, premium } while the share prompt is up
  const [found, setFound] = useState(null); // { result, copy, query } while the topic-finder card is up
  const lookedUpRef = useRef('');

  // the app keeps pages it has left (hidden); a hidden copy draws nothing
  useLayoutEffect(() => {
    const page = holder.current?.closest('.page');
    if (!page) return undefined;
    const see = () => setShown(!page.hidden);
    see();
    const mo = new MutationObserver(see);
    mo.observe(page, { attributes: true, attributeFilter: ['hidden'] });
    return () => mo.disconnect();
  }, []);
  useBodyClass('in-study', shown);
  useBodyClass('in-session', shown && !!id);

  // keep the dock above the on-screen keyboard
  useEffect(() => {
    const vv = window.visualViewport;
    const el = root.current;
    if (!vv || !el) return undefined;
    const fit = () => { el.style.setProperty('--sess-h', `${Math.round(vv.height)}px`); el.style.setProperty('--sess-top', `${Math.round(vv.offsetTop)}px`); };
    fit();
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, [shown]);

  useEffect(() => { setSheet(false); }, [id, panel]);

  const reload = useCallback(async () => {
    try { setList(await listSessions().then((r) => (Array.isArray(r) ? r : []))); setProblem(''); }
    catch { setProblem("Couldn't load your sessions just now. Check your connection."); }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const itemsRef = useRef([]);
  itemsRef.current = items;
  const reading = items.some((i) => i.state === 'reading');
  const addFiles = async (picked) => {
    setErr('');
    setFound(null);
    const files = [...(picked || [])];
    let added = 0;
    for (const f of files) {
      if (kindOf(f) === 'unsupported') { setErr(`${f.name}: Crux reads PDF, Word, text and photos. That file is none of these.`); continue; }
      if (itemsRef.current.length + added >= MAX_SOURCES) { setErr(`${MAX_SOURCES} files at most in one session.`); break; }
      added += 1;
      const key = `${f.name}-${f.size}-${++count.current}`;
      setItems((cur) => [...cur, { key, name: f.name, kind: kindOf(f), state: 'reading' }]);
      readFile(f, tutorCall, { photoData }).then(
        (r) => { setItems((cur) => cur.map((i) => (i.key === key ? { ...i, state: 'ready', text: r.text } : i))); offerShare(); },
        (e) => { setItems((cur) => cur.filter((i) => i.key !== key)); setErr(`${f.name}: ${e.message}`); },
      );
    }
  };
  // right after the student adds their own file: ask the server how many they have shared, then maybe invite them
  const offerShare = () => {
    if (shownThisSession) return;
    api('GET', 'uploads').then((r) => {
      const credits = r?.credits;
      if (!credits || shownThisSession) return;
      if (shouldPrompt({ addedOwnFile: true, premium: credits.premium, snoozedUntil: Number(recall(SNOOZE_KEY, 0)), shownThisSession, now: Date.now() })) {
        shownThisSession = true;
        setShare(credits);
      }
    }).catch(() => {});
  };
  const snooze = () => { remember(SNOOZE_KEY, String(snoozeUntil(Date.now()))); setShare(null); };
  const take = (e) => { addFiles(e.target.files); e.target.value = ''; };
  const closeHub = () => { setHub(false); setTimeout(() => plusRef.current?.focus(), 0); }; // the + menu that opened it is gone, so focus goes back to its button
  const toHubItems = (picked) => picked.slice(0, MAX_HUB_PICK).map((f) => ({ key: `hub-${f.id}`, name: f.name, kind: kindOf({ name: f.name }), state: 'ready', fileId: f.id, file: f }));
  const addHub = (picked) => {
    closeHub();
    setFound(null);
    setItems((cur) => [...cur.filter((i) => !i.fileId), ...toHubItems(picked)]);
  };

  const submit = async ({ picked, skipFind = false } = {}) => {
    const text = draft.trim();
    if (!text || busy || reading) return;
    if (!navigator.onLine) { setErr("Couldn't reach Crux. Check your connection and try again."); return; }
    const activeItems = picked ?? items;
    if (!skipFind && activeItems.length === 0 && lookedUpRef.current !== text) {
      setBusy(true); setErr('');
      lookedUpRef.current = text;
      let res = null;
      try { res = await api('GET', `find?q=${encodeURIComponent(text.slice(0, 200))}`); } catch { /* failed lookup never blocks */ }
      const copy = res ? finderCopy(res) : null;
      if (copy) {
        setFound({ result: res, copy, query: text });
        setBusy(false);
        return;
      }
      setBusy(false);
    }
    setFound(null);
    setBusy(true); setErr('');
    try {
      const sources = activeItems.map((i) => (i.fileId ? { type: 'hub', fileId: i.fileId } : { type: 'file', name: i.name, text: i.text }));
      const newId = await createSession({ kind: mode, title: text.slice(0, 60), unit, sources });
      firstRef.current = { id: newId, text };
      setAttached({ id: newId, names: activeItems.map((i) => i.name) });
      setDraft(''); setItems([]); lookedUpRef.current = '';
      go(href('session', newId));
      reload();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const addFromFinder = (picked) => {
    const next = [...items.filter((i) => !i.fileId), ...toHubItems(picked)];
    setItems(next);
    setFound(null);
    submit({ picked: next, skipFind: true });
  };
  const skipFinder = () => { setFound(null); submit({ skipFind: true }); };
  const dismissFinder = useCallback(() => { setFound(null); setTimeout(() => input.current?.focus(), 0); }, []);

  const fresh = () => { setDraft(''); setItems([]); setErr(''); setFound(null); lookedUpRef.current = ''; setSheet(false); go(href('study')); setTimeout(() => input.current?.focus(), 50); };
  const showAll = () => { if (panel) searchRef.current?.focus(); else setSheet(true); };
  const onFirstSent = useCallback(() => { firstRef.current = null; }, []);
  const first = id && firstRef.current?.id === id ? firstRef.current : null;

  const unitTitle = units.find((u) => u.code === unit)?.title || '';
  const title = id ? (info.title || 'Session') : 'Study';
  const plan = s?.data?.studyPlan;
  const step = plan ? nextPlanStep(plan, s.data.startedSteps) : null;
  const latest = useMemo(() => sortList(list || [], 'date', 'desc').slice(0, 3), [list]);

  const sessionsList = (inSheet) => (
    <Sessions list={list} problem={problem} id={id} go={go} reload={reload} inSheet={inSheet} searchRef={inSheet ? undefined : searchRef} onPick={() => setSheet(false)} />
  );

  return (
    <div ref={holder} className="sess-holder">
      {shown && (
        <div className="st" ref={root} data-session={id ? '' : undefined}>
          {panel && (
            <aside className="st-side glass" aria-label="Your sessions">
              <button type="button" className="btn st-new" onClick={fresh}><Icon name="plus" />New session</button>
              {sessionsList(false)}
            </aside>
          )}

          <section className="st-main" aria-label={title}>
            {id ? (
              <>
                <header className={`page-head st-head sess-head${phone ? ' glass' : ''}`}>
                  <a className="navbtn" href={href('study')} aria-label="Back to Study"><Icon name="back" /></a>
                  <h1 title={title}>{title}</h1>
                  {info.left != null && <span className="chip sess-left" role="status" aria-live="polite" data-zero={info.left === 0 || undefined}><span className="num">{info.left}</span> left today</span>}
                </header>
                <LazyBoundary key={id}><Suspense fallback={<div className="sess-body" aria-busy="true"><div className="sess-col"><div className="skeleton" style={{ height: 24, width: '70%' }} /><div className="skeleton" style={{ height: 120 }} /></div></div>}><SessionPane key={id} id={id} first={first} onFirstSent={onFirstSent} filesNow={attached?.id === id ? attached.names : []} onInfo={setInfo} onSettled={reload} /></Suspense></LazyBoundary>
              </>
            ) : (
              <>
                <div className="sess-body st-home">
                  <div className="st-col">
                    <header className="page-head st-head">
                      <div className="st-headtext">
                        <h1>Study</h1>
                        <p><span className="num">{unit}</span>{unitTitle ? ` · ${unitTitle}` : ''}</p>
                      </div>
                      {!panel && <button type="button" className="btn" onClick={() => setSheet(true)} aria-haspopup="dialog"><Icon name="menu" />Sessions</button>}
                    </header>

                    {latest.length > 0 ? (
                      <section aria-labelledby="st-resume">
                        <h2 className="list-title" id="st-resume">Pick up where you left off</h2>
                        <div className="list">
                          {latest.map((x) => (
                            <a key={x.id} className="list-row" href={href('session', x.id)}>
                              <span className="row-main"><span className="st-name">{x.title || 'Untitled session'}</span><span className="row-sub">{metaOf(x)}</span></span>
                              <span className="chev"><Icon name="chevron" /></span>
                            </a>
                          ))}
                          <button type="button" className="list-row" onClick={showAll}>
                            <span className="row-main"><span>All sessions</span></span>
                            <span className="chev"><Icon name="chevron" /></span>
                          </button>
                        </div>
                      </section>
                    ) : list && !problem ? (
                      <section className="card st-first" aria-label="No sessions yet">
                        <p className="row-sub">No sessions yet. Write what you want to learn below and it will wait here for you.</p>
                      </section>
                    ) : null}

                    <div className="list">
                      <a className="list-row" href={plan ? href('plan') : href('intake')}>
                        <span className="st-ico"><Icon name="calendar" /></span>
                        <span className="row-main">
                          <span>{plan ? 'Your study plan' : 'Make my study plan'}</span>
                          <span className="row-sub">{plan ? (step ? `Next: ${step.topic}` : 'Every step is started') : 'Answer a few questions and Crux sets your weeks.'}</span>
                        </span>
                        <span className="chev"><Icon name="chevron" /></span>
                      </a>
                    </div>

                    <Hint />
                  </div>
                </div>
                {share && <SharePrompt credits={share} onLater={snooze} onClose={() => setShare(null)} />}
                {found && <FinderCard key={found.query} result={found.result} copy={found.copy} units={units} busy={busy} onAdd={addFromFinder} onSkip={skipFinder} onDismiss={dismissFinder} />}
                <footer className="st-dock glass">
                  {items.length > 0 && <ul className="st-chips" aria-label="Added files">{items.map((i) => <Chip key={i.key} item={i} onRemove={() => setItems((cur) => cur.filter((x) => x.key !== i.key))} />)}</ul>}
                  {err && <p className="sess-error" role="alert"><span>{err}</span></p>}
                  <form className="st-composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                    <button type="button" ref={plusRef} className="navbtn st-plus" aria-label="Add photos or files" aria-haspopup="dialog" onClick={() => setMenu(true)}><Icon name="plus" /></button>
                    <label className="visually-hidden" htmlFor={inputId}>What do you want to learn?</label>
                    <textarea
                      id={inputId} data-new-input ref={input} rows={1} value={draft} placeholder="What do you want to learn?"
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraft(v);
                        if (found && v.trim() !== found.query) setFound(null);
                        e.target.style.height = 'auto';
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 168)}px`;
                      }}
                      onKeyDown={(e) => { if (enterSends(e.nativeEvent ?? e, { anyFine: anyFinePointer() })) { e.preventDefault(); submit(); } }}
                    />
                    <div className="segmented small st-mode" role="radiogroup" aria-label="How to study">
                      {[['teach', 'Teach'], ['practice', 'Practice']].map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)}>{label}</button>)}
                    </div>
                    <button type="submit" className="btn primary st-send" disabled={busy || reading || !draft.trim()} aria-label="Send">{busy ? '…' : <Icon name="send" />}</button>
                  </form>
                  <input ref={photoIn} type="file" accept="image/*" capture="environment" className="visually-hidden" tabIndex={-1} aria-label="Take a photo" onChange={take} />
                  <input ref={fileIn} type="file" multiple accept={ACCEPT} className="visually-hidden" tabIndex={-1} aria-label="Upload files" onChange={take} />
                </footer>
              </>
            )}
          </section>

          {menu && (
            <Sheet title="Add to your session" onClose={() => setMenu(false)}>
              <ul className="st-choices">
                <li><button type="button" className="more-row" onClick={() => { setMenu(false); photoIn.current?.click(); }}><span className="st-ico"><Icon name="camera" /></span><span className="row-main"><span className="more-name">Take photo</span><span className="row-sub">Photograph your handwritten notes</span></span></button></li>
                <li><button type="button" className="more-row" onClick={() => { setMenu(false); fileIn.current?.click(); }}><span className="st-ico"><Icon name="file" /></span><span className="row-main"><span className="more-name">Upload files</span><span className="row-sub">PDF, Word, text or photos from this device</span></span></button></li>
                <li><button type="button" className="more-row" onClick={() => { setMenu(false); setHub(true); }}><span className="st-ico"><Icon name="files" /></span><span className="row-main"><span className="more-name">From the Hub</span><span className="row-sub">Notes and papers from your units</span></span></button></li>
              </ul>
            </Sheet>
          )}
          {sheet && !panel && (
            <Sheet title="Sessions" size="tall" focus="input" onClose={() => setSheet(false)}>
              <button type="button" className="btn st-new" onClick={fresh}><Icon name="plus" />New session</button>
              {sessionsList(true)}
            </Sheet>
          )}
          {hub && <HubPicker units={units} unit={unit} picked={items.filter((i) => i.fileId).map((i) => i.file)} onAdd={addHub} onClose={closeHub} />}
        </div>
      )}
    </div>
  );
}
