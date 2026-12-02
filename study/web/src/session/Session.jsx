import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { href, useRoute } from '../route.js';
import { Icon } from '../icons.jsx';
import { cleanMarkdown } from '../notes-parse.js';
import Markdown, { copyText } from '../md/Markdown.jsx';
import { dismiss, getSession, OFFLINE_LINE, sendTurn } from './api.js';
import { AnsweredCard, ConcludeCard, PlanCard, ProblemCard, QuestionCard, ThinkingBubble } from './Cards.jsx';
import { canCarryOn, dismissedAnswer, failedLine, optimisticFor, pausedAfterCheck, pendingOf, planOf, problemOf, toolQuestionKind, viewOf } from './model.js';

// #/session/<id>: one tutor session. Messages take the whole screen, one card at a time needs an answer, and the
// composer sits above the keyboard. The turn is a stream (api.js); the saved record is read again when it settles.
const WAIT_KEY = (id) => `crux-tutor-wait:${id}`;
const readWait = (id) => { try { const w = JSON.parse(localStorage.getItem(WAIT_KEY(id))); return Array.isArray(w) ? w : []; } catch { return []; } };
const saveWait = (id, list) => { try { if (list.length) localStorage.setItem(WAIT_KEY(id), JSON.stringify(list)); else localStorage.removeItem(WAIT_KEY(id)); } catch { /* private window */ } };
const LIVE = 'c_live';
let open = 0; // screens open now (the app can briefly hold two while it swaps pages)
const QUESTION = /^tool-(probe|quiz|explain|recall|ask_user_question)$/;
const fine = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

const Glyph = ({ d }) => <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
function Dots() { return <span className="sess-dots" aria-hidden="true"><i /><i /><i /></span>; }

function PlanSheet({ plan, onClose }) {
  return (
    <div className="sess-scrim" onClick={onClose}>
      <section className="sess-sheet" role="dialog" aria-modal="true" aria-label="Study plan" onClick={(e) => e.stopPropagation()}>
        <header><h2>Plan for this session</h2><button type="button" className="navbtn" onClick={onClose} aria-label="Close plan"><Icon name="close" /></button></header>
        <ol className="sess-steps">
          {plan.nodes.map((n) => <li key={n.id} data-status={n.status}><b>{n.title}</b>{n.summary && <span className="row-sub">{n.summary}</span>}</li>)}
        </ol>
      </section>
    </div>
  );
}

// The app keeps pages it has left (hidden). A hidden copy draws nothing and loads nothing; the visible one does the work.
export default function Session({ id }) {
  const holder = useRef(null);
  const [shown, setShown] = useState(true);
  useLayoutEffect(() => {
    const page = holder.current?.closest('.page');
    if (!page) return undefined;
    const see = () => setShown(!page.hidden);
    see();
    const mo = new MutationObserver(see);
    mo.observe(page, { attributes: true, attributeFilter: ['hidden'] });
    return () => mo.disconnect();
  }, []);
  return <div ref={holder} className="sess-holder">{shown && <SessionLive key={id} id={id} />}</div>;
}

function SessionLive({ id }) {
  const route = useRoute();
  const active = route.name === 'session' && route.rest[0] === id;
  const [rec, setRec] = useState(null);
  const [problem, setProblem] = useState('');
  const [extra, setExtra] = useState([]); // record lines added since the last load: the student's input, then the turn's
  const [live, setLive] = useState(null);
  const [execs, setExecs] = useState(() => new Map());
  const [phase, setPhase] = useState('idle'); // idle | sending | still
  const [err, setErr] = useState('');
  const [left, setLeft] = useState(null);
  const [draft, setDraft] = useState('');
  const [waiting, setWaiting] = useState(() => readWait(id));
  const [planOpen, setPlanOpen] = useState(false);
  const body = useRef(null);
  const root = useRef(null);
  const stick = useRef(true);
  const counter = useRef(0);
  const busyRef = useRef(false);

  // while a session is open the app's bars shrink to this screen's own header
  useEffect(() => {
    if (!active) return undefined;
    open += 1;
    document.body.classList.add('in-session');
    return () => { open -= 1; if (open <= 0) document.body.classList.remove('in-session'); };
  }, [active]);
  // keep the composer above the on-screen keyboard
  useEffect(() => {
    const vv = window.visualViewport;
    const el = root.current;
    if (!vv || !el || !active) return undefined;
    const fit = () => { el.style.setProperty('--sess-h', `${Math.round(vv.height)}px`); el.style.setProperty('--sess-top', `${Math.round(vv.offsetTop)}px`); };
    fit();
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, [active, rec]);

  const load = useCallback(async () => {
    try {
      const v = await getSession(id);
      setRec(v); setExtra([]); setLive(null); setExecs(new Map());
      if (v.answersLeft != null) setLeft(v.answersLeft);
      setProblem('');
      return v;
    } catch (e) {
      setProblem(e.status === 404 ? 'not-found' : e.message);
      return null;
    }
  }, [id]);
  useEffect(() => { load().then((v) => { if (v?.running) setPhase('still'); }); }, [load]);

  // "Still working": the turn carries on on the server; read the record every 3 seconds until it stops
  useEffect(() => {
    if (phase !== 'still') return undefined;
    const t = setInterval(async () => {
      try { const v = await getSession(id); if (!v.running) { setRec(v); setExtra([]); setLive(null); setExecs(new Map()); if (v.answersLeft != null) setLeft(v.answersLeft); setPhase('idle'); } } catch { /* keep trying */ }
    }, 3000);
    return () => clearInterval(t);
  }, [phase, id]);

  const onEvent = useCallback((ev) => {
    const m = ev.message;
    if ((ev.type === 'message_start' || ev.type === 'message_update') && m?.role === 'assistant') setLive({ ...m, id: LIVE });
    else if (ev.type === 'message_end' && m && (m.role === 'assistant' || m.role === 'toolResult')) {
      setExtra((x) => [...x, { ...m, id: `c_${++counter.current}` }]);
      if (m.role === 'assistant') setLive(null);
    } else if (ev.type === 'tool_execution_end') {
      setExecs((p) => new Map(p).set(ev.toolCallId, { isError: !!ev.isError, output: ev.result?.details ?? undefined, errorText: ev.result?.content?.[0]?.text }));
    } else if (ev.type === 'allowance') setLeft(ev.left);
    else if (ev.type === 'error') setErr(ev.errorText || 'The tutor couldn\'t answer just now. Send your message again.');
  }, []);

  const messages = useMemo(() => (rec ? [...rec.messages, ...extra, ...(live ? [live] : [])] : []), [rec, extra, live]);
  const running = phase !== 'idle';
  const streaming = useMemo(() => new Set(live ? [LIVE] : []), [live]);
  const view = useMemo(() => viewOf(messages, running, execs, streaming), [messages, running, execs, streaming]);
  const kind = rec?.kind;
  const pending = running ? null : pendingOf(messages);
  const activeProblem = kind === 'practice' && !running && !pending ? problemOf(messages) : null;
  const failed = running ? '' : failedLine(messages);
  const plan = useMemo(() => (rec ? planOf(rec.tree, messages) : null), [rec, messages]);

  const send = useCallback(async (input, { fromWait = false } = {}) => {
    if (busyRef.current) return false;
    const text = input.type === 'text' ? input.text : '';
    if (!navigator.onLine) {
      if (text && !fromWait) { setWaiting((w) => { const n = [...w, text]; saveWait(id, n); return n; }); setDraft(''); return true; }
      setErr(OFFLINE_LINE); return false;
    }
    busyRef.current = true;
    setErr(''); setPhase('sending'); stick.current = true;
    setExtra((x) => [...x, ...optimisticFor(input, pendingOf(messages))]);
    if (text) setDraft('');
    let still = false;
    let spent = false;
    try {
      await sendTurn({ sessionId: id, turnId: crypto.randomUUID(), input, onEvent });
    } catch (e) {
      if (e.status === 409) { still = true; if (text) setDraft(text); }
      else if (e.status === 0 && e.dropped) { still = true; }
      else {
        setErr(e.status === 0 ? OFFLINE_LINE : e.message);
        if (e.status === 429) { spent = true; setLeft(0); }
        if (text) { if (e.status === 0 && fromWait) { /* stays queued below */ } else setDraft(text); }
        if (text && e.status === 0 && !fromWait) { setWaiting((w) => { const n = [...w, text]; saveWait(id, n); return n; }); setDraft(''); }
      }
    }
    busyRef.current = false;
    if (still) { setPhase('still'); return true; }
    const v = await load();
    if (spent) setLeft(0);
    setPhase(v?.running ? 'still' : 'idle');
    return true;
  }, [id, load, messages, onEvent]);

  // a message typed offline goes when the connection is back
  useEffect(() => {
    const go = async () => {
      const list = readWait(id);
      if (!list.length || busyRef.current || !navigator.onLine) return;
      const [first, ...rest] = list;
      saveWait(id, rest); setWaiting(rest);
      const ok = await send({ type: 'text', text: first }, { fromWait: true });
      if (!ok || !navigator.onLine) { const back = [first, ...readWait(id)]; saveWait(id, back); setWaiting(back); }
    };
    window.addEventListener('online', go);
    if (rec && phase === 'idle') go();
    return () => window.removeEventListener('online', go);
  }, [id, rec, phase, send]);

  const skipQuestion = async () => {
    if (!pending) return;
    try { await dismiss(id, { type: 'dismiss', toolCallId: pending.toolCallId, answer: dismissedAnswer(toolQuestionKind(pending.tool), pending.input.question) }); await load(); } catch (e) { setErr(e.message); }
  };
  const skipProblem = async () => {
    if (!activeProblem) return;
    try { await dismiss(id, { type: 'dismiss-problem', problemCallId: activeProblem.toolCallId }); await load(); } catch (e) { setErr(e.message); }
  };
  const submitText = () => {
    const text = draft.trim();
    if (!text || running) return;
    send(activeProblem ? { type: 'thinking', problemCallId: activeProblem.toolCallId, text } : { type: 'text', text });
  };

  // scroll: follow the newest text unless the student has scrolled up to read
  const onScroll = () => { const b = body.current; if (b) stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 120; };
  useEffect(() => {
    const b = body.current;
    if (b && stick.current) b.scrollTop = b.scrollHeight;
  }, [view, phase, pending, failed, waiting, err]);

  const copyAll = (e, text) => {
    const b = e.currentTarget;
    copyText(text).then((ok) => { b.textContent = ok ? 'Copied' : 'Could not copy'; setTimeout(() => { b.textContent = 'Copy'; }, 1600); });
  };

  if (problem === 'not-found') return <div className="empty"><h1>That session isn't here</h1><a className="btn" href={href('study')}>Back to Study</a></div>;
  if (!rec) {
    return (
      <div className="sess" ref={root}>
        <header className="sess-head"><a className="navbtn" href={href('study')} aria-label="Back to Study"><Glyph d="M15 5l-7 7 7 7" /></a><h1>Session</h1></header>
        <div className="sess-body" aria-busy="true">
          {problem ? <p className="notice bad" role="alert">{problem} <button type="button" className="btn plain" onClick={load}>Try again</button></p> : <div className="sess-col"><div className="skeleton" style={{ height: 24, width: '70%' }} /><div className="skeleton" style={{ height: 120 }} /></div>}
        </div>
      </div>
    );
  }

  const lastIdx = view.length - 1;
  const lastText = (m) => { for (let i = m.parts.length - 1; i >= 0; i--) if (m.parts[i].type === 'text') return i; return -1; };
  const placeholder = activeProblem ? 'Your working or answer' : kind === 'practice' ? 'Ask for a problem' : 'Reply to your tutor';
  const chips = [];
  if (!running) {
    if (activeProblem) chips.push(['Skip this problem', skipProblem]);
    else if (kind === 'practice' && !pending) chips.push(['Next problem', () => send({ type: 'next' })]);
    if (kind === 'teach' && !pending && pausedAfterCheck(messages)) chips.push(['Next question', () => send({ type: 'next' })]);
    if (!pending && !failed && canCarryOn(messages)) chips.push(['Carry on', () => send({ type: 'continue' })]);
  }

  return (
    <div className="sess" ref={root}>
      <header className="sess-head">
        <a className="navbtn" href={href('study')} aria-label="Back to Study"><Glyph d="M15 5l-7 7 7 7" /></a>
        <h1 title={rec.title}>{rec.title || 'Session'}</h1>
        {left != null && <span className="chip sess-left" role="status" aria-live="polite" data-zero={left === 0 || undefined}><span className="num">{left}</span> left today</span>}
      </header>
      <div className="sess-body" ref={body} onScroll={onScroll}>
        <div className="sess-col">
          {view.map((m, mi) => {
            if (m.role === 'user') {
              return m.parts.map((p, pi) => {
                if (p.type === 'text') return <div key={`${m.id}-${pi}`} className="sess-user"><span className="sess-pre">{p.text}</span></div>;
                if (p.type === 'data-practice-thinking') return <ThinkingBubble key={p.id} data={p.data} />;
                if (p.type === 'data-practice-next') return <p key={p.id} className="sess-line">{p.data?.label || 'Next problem'}</p>;
                return null;
              });
            }
            const texts = m.parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n\n');
            const lt = lastText(m);
            return (
              <article key={m.id} className="sess-tutor">
                {m.parts.map((p, pi) => {
                  const key = p.id || p.toolCallId || `${m.id}-${pi}`;
                  if (p.type === 'text') return <Markdown key={key} text={p.text} streaming={running && mi === lastIdx && pi === lt} />;
                  if (QUESTION.test(p.type)) {
                    if (p.state === 'output-available') return <AnsweredCard key={key} part={p} />;
                    if (p.state === 'input-streaming') return <p key={key} className="sess-line"><Dots /> Writing a question</p>;
                    if (pending && p.toolCallId === pending.toolCallId) return <QuestionCard key={`${key}:${pending.key}`} pending={pending} disabled={running} onSkip={skipQuestion} onAnswer={(answer) => send({ type: 'answer', toolCallId: pending.toolCallId, answer })} />;
                    return null;
                  }
                  if (p.type === 'tool-problem') return p.state === 'input-streaming' ? <p key={key} className="sess-line"><Dots /> Writing a problem</p> : <ProblemCard key={key} part={p} />;
                  if (p.type === 'tool-conclude') return <ConcludeCard key={key} part={p} />;
                  if (p.type === 'data-plan-block') return <PlanCard key={key} data={p.data} />;
                  return null;
                })}
                {texts && !(running && mi === lastIdx) && <button type="button" className="sess-copy" onClick={(e) => copyAll(e, texts)} aria-label="Copy this message">Copy</button>}
              </article>
            );
          })}
          {waiting.map((w, i) => (
            <div key={`w${i}`} className="sess-user sess-waiting"><span className="sess-pre">{w}</span><span className="row-sub">Waiting for a connection. <button type="button" className="btn plain" onClick={() => { const n = waiting.filter((_, k) => k !== i); saveWait(id, n); setWaiting(n); }}>Cancel</button></span></div>
          ))}
          {phase === 'sending' && !live && <p className="sess-line" role="status"><Dots /> Thinking</p>}
          {phase === 'still' && <p className="sess-line sess-still" role="status"><Dots /> Still working. This can take a minute; your answer will appear here.</p>}
          {(err || failed) && (
            <p className="sess-error" role="alert">
              <span>{err || failed}</span>
              {failed && !err && <button type="button" className="btn" onClick={() => send({ type: 'retry' })}>Try again</button>}
            </p>
          )}
        </div>
      </div>
      <footer className="sess-dock">
        {plan && <button type="button" className="sess-planstrip" onClick={() => setPlanOpen(true)} aria-haspopup="dialog"><span className="num">Step {plan.at + 1} of {plan.nodes.length}</span><span className="sess-plan-title">{plan.current.title}</span><Glyph d="M6 15l6-6 6 6" /></button>}
        {chips.length > 0 && <div className="sess-chips">{chips.map(([label, fn]) => <button key={label} type="button" className="chip" onClick={fn}>{label}</button>)}</div>}
        {pending ? (
          <p className="sess-hint">Answer the question above, or skip it.</p>
        ) : (
          <form className="sess-composer" onSubmit={(e) => { e.preventDefault(); submitText(); }}>
            <label className="sr-only" htmlFor="sess-input">Your message</label>
            <textarea
              id="sess-input" rows={1} value={draft} placeholder={placeholder} disabled={running}
              onChange={(e) => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 168)}px`; }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && fine()) { e.preventDefault(); submitText(); } }}
              onPaste={(e) => {
                const t = e.clipboardData?.getData('text/plain') || '';
                if (/!\[\[|\[\[|^---\r?\n/.test(t)) { // notes copied from Obsidian or Notion: tidy them, keep every line break
                  e.preventDefault();
                  const el = e.target; const clean = cleanMarkdown(t);
                  setDraft(el.value.slice(0, el.selectionStart) + clean + el.value.slice(el.selectionEnd));
                }
              }}
            />
            <button type="submit" className="btn primary sess-send" disabled={running || !draft.trim()} aria-label="Send">{running ? 'Sending…' : 'Send'}</button>
          </form>
        )}
      </footer>
      {planOpen && plan && <PlanSheet plan={plan} onClose={() => setPlanOpen(false)} />}
    </div>
  );
}
