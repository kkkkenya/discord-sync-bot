import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../icons.jsx';
import Sheet from '../Sheet.jsx';
import { cleanMarkdown } from '../notes-parse.js';
import Markdown, { copyText } from '../md/Markdown.jsx';
import { dismiss, getSession, getSourceText, OFFLINE_LINE, sendTurn } from './api.js';
import { SourcesPanel, useSources } from './Sources.jsx';
import { AnsweredCard, ConcludeCard, PlanCard, ProblemCard, QuestionCard, ThinkingBubble } from './Cards.jsx';
import { canCarryOn, dismissedAnswer, failedLine, optimisticFor, pausedAfterCheck, pendingOf, planOf, problemOf, toolQuestionKind, viewOf } from './model.js';
import { anyFinePointer, clearsDraft, enterSends } from './composer.js';
import { writingLine } from './writing.js';
import { newWait, outcome, readWait, saveWait } from './wait.js';

// One tutor session, embedded in the Study screen (study/Study.jsx draws the header and the left column). Messages take the whole screen, one card at a time needs an answer, and the
// composer sits above the keyboard. The turn is a stream (api.js); the saved record is read again when it settles.
const LIVE = 'c_live';
const QUESTION = /^tool-(probe|quiz|explain|recall|ask_user_question)$/;

const Glyph = ({ d }) => <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
function Dots() { return <span className="sess-dots" aria-hidden="true"><i /><i /><i /></span>; }

function PlanSheet({ plan, onClose }) {
  return (
    <Sheet title="Plan for this session" onClose={onClose}>
      <ol className="sess-steps">
        {plan.nodes.map((n) => <li key={n.id} data-status={n.status}><b>{n.title}</b>{n.summary && <span className="row-sub">{n.summary}</span>}</li>)}
      </ol>
    </Sheet>
  );
}

// first: { text } (the student's first message, sent once the session record is loaded); onFirstSent clears it.
// filesNow: names to list when the saved record has no sources yet. onInfo({ title, left, kind }) and onSettled() tell the screen around it.
export function SessionPane({ id, first, onFirstSent, filesNow = [], onInfo, onSettled }) {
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
  const [retryTick, setRetryTick] = useState(0);
  const holdRef = useRef(false); // a waiting message failed: don't send it again at once
  const retryTimer = useRef(0);
  const body = useRef(null);
  const firstDone = useRef(false);
  const stick = useRef(true);
  const counter = useRef(0);
  const busyRef = useRef(false);
  const streamStart = useRef(new Map());
  const [tick, setTick] = useState(() => Date.now());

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
  // the context sidebar: the session's files, opened where the tutor's latest message points (Sources.jsx)
  const src = useSources(id, rec?.sources, messages);
  const sourceText = useCallback((n) => getSourceText(id, n), [id]);
  const running = phase !== 'idle';
  const streaming = useMemo(() => new Set(live ? [LIVE] : []), [live]);
  const view = useMemo(() => viewOf(messages, running, execs, streaming), [messages, running, execs, streaming]);
  const hasStreaming = useMemo(() => view.some((m) => m.role !== 'user' && m.parts.some((p) => p.state === 'input-streaming' && (QUESTION.test(p.type) || p.type === 'tool-problem' || p.type === 'tool-study_guide'))), [view]);
  useEffect(() => {
    if (!hasStreaming) { streamStart.current.clear(); return undefined; }
    setTick(Date.now());
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [hasStreaming]);
  const kind = rec?.kind;
  const pending = running ? null : pendingOf(messages);
  const activeProblem = kind === 'practice' && !running && !pending ? problemOf(messages) : null;
  const failed = running ? '' : failedLine(messages);
  const plan = useMemo(() => (rec ? planOf(rec.tree, messages) : null), [rec, messages]);

  const addWaiting = useCallback((entry) => setWaiting((w) => { const n = [...w, entry]; saveWait(id, n); return n; }), [id]);
  const holdWaiting = useCallback((kind) => {
    holdRef.current = true;
    clearTimeout(retryTimer.current);
    if (kind === 'later') retryTimer.current = setTimeout(() => { holdRef.current = false; setRetryTick((n) => n + 1); }, 20000);
  }, []);
  useEffect(() => () => clearTimeout(retryTimer.current), []);

  // resolves to what happened (wait.js outcome), or false when nothing was tried
  const send = useCallback(async (input, { fromWait = null } = {}) => {
    if (busyRef.current) return false;
    const draftText = clearsDraft(input) ? input.text : '';
    const waitText = input.type === 'text' ? input.text : '';
    if (!navigator.onLine) {
      if (waitText && !fromWait) { addWaiting(newWait(waitText)); setDraft(''); return 'later'; }
      setErr(OFFLINE_LINE); return false;
    }
    busyRef.current = true;
    setErr(''); setPhase('sending'); stick.current = true;
    setExtra((x) => [...x, ...optimisticFor(input, pendingOf(messages))]);
    if (draftText) setDraft('');
    let still = false;
    let spent = false;
    let result = 'sent';
    const turnId = fromWait?.turnId || crypto.randomUUID();
    try {
      await sendTurn({ sessionId: id, turnId, input, onEvent });
    } catch (e) {
      result = outcome(e);
      if (e.status === 409) { still = true; if (draftText && !fromWait) setDraft(draftText); }
      else if (e.status === 0 && e.dropped) { still = true; }
      else {
        setErr(e.status === 0 ? OFFLINE_LINE : e.message);
        if (e.status === 429) { spent = true; setLeft(0); }
        // a waiting message stays waiting unless it was refused for good; then it goes back in the box
        if (draftText && (!fromWait || result === 'refused')) setDraft((d) => d || draftText);
        if (waitText && e.status === 0 && !fromWait) { addWaiting(newWait(waitText, turnId)); setDraft(''); holdWaiting('later'); }
      }
    }
    busyRef.current = false;
    if (still) { setPhase('still'); return result; }
    const v = await load();
    if (spent) setLeft(0);
    setPhase(v?.running ? 'still' : 'idle');
    onSettled?.();
    return result;
  }, [id, load, messages, onEvent, onSettled, addWaiting, holdWaiting]);

  // a message typed offline goes when the connection is back
  useEffect(() => {
    const go = async () => {
      const list = readWait(id);
      if (!list.length || busyRef.current || holdRef.current || !navigator.onLine) return;
      const [next] = list;
      setWaiting(list.slice(1));
      // it stays in storage until Crux has it, so closing the app now can't lose it
      const result = await send({ type: 'text', text: next.text }, { fromWait: next });
      const rest = readWait(id).filter((w) => w.turnId !== next.turnId);
      const left = result === 'sent' || result === 'refused' ? rest : [next, ...rest];
      saveWait(id, left); setWaiting(left);
      if (result === 'later' || result === 'hold') holdWaiting(result);
    };
    const back = () => { holdRef.current = false; go(); };
    window.addEventListener('online', back);
    if (rec && phase === 'idle') go();
    return () => window.removeEventListener('online', back);
  }, [id, rec, phase, send, retryTick, holdWaiting]);

  // the first message of a new session goes as soon as the empty record is loaded
  useEffect(() => {
    if (!first || firstDone.current || !rec) return;
    firstDone.current = true;
    onFirstSent?.();
    send({ type: 'text', text: first.text });
  }, [first, rec, send, onFirstSent]);
  useEffect(() => { onInfo?.({ title: rec?.title, left, kind: rec?.kind }); }, [rec?.title, rec?.kind, left, onInfo]);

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

  if (problem === 'not-found') return <div className="sess-body"><div className="sess-col"><h2>That session isn't here</h2><p className="row-sub">It may have been deleted. Pick another from the list, or start a new one.</p></div></div>;
  if (!rec) {
    return (
      <div className="sess-body" aria-busy="true">
        {problem ? <p className="notice bad" role="alert">{problem} <button type="button" className="btn plain" onClick={load}>Try again</button></p> : <div className="sess-col"><div className="skeleton" style={{ height: 24, width: '70%' }} /><div className="skeleton" style={{ height: 120 }} /></div>}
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
  if (src.target?.ref && !src.open) chips.push([`Show ${src.label}`, src.showRef]);

  const renderWriting = (key, part) => {
    if (!streamStart.current.has(key)) streamStart.current.set(key, Date.now());
    const { label, seconds, preview } = writingLine(part, Math.max(0, tick - streamStart.current.get(key)));
    return (
      <div key={key}>
        <p className="sess-line"><Dots /> {label} · {seconds} s</p>
        {preview && <Markdown text={preview} streaming />}
      </div>
    );
  };

  const sources = (rec.sources?.length ? rec.sources.map((x) => x.name) : filesNow).filter(Boolean);
  return (
    <>
      <div className="sess-body" ref={body} onScroll={onScroll}>
        <div className="sess-col">
          {sources.length > 0 && <ul className="st-chips st-attached" aria-label="Files in this session">{sources.map((n, i) => <li key={`${n}${i}`} className="st-chip">{src.docs[i] ? <button type="button" className="srcs-chip" onClick={() => src.show(i)} aria-label={`Open ${n}`}><Icon name="file" /><span className="st-chip-name">{n}</span></button> : <><Icon name="file" /><span className="st-chip-name">{n}</span></>}</li>)}</ul>}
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
                    if (p.state === 'input-streaming') return renderWriting(key, p);
                    if (pending && p.toolCallId === pending.toolCallId) return <QuestionCard key={`${key}:${pending.key}`} pending={pending} disabled={running} onSkip={skipQuestion} onAnswer={(answer) => send({ type: 'answer', toolCallId: pending.toolCallId, answer })} />;
                    return null;
                  }
                  if (p.type === 'tool-problem') return p.state === 'input-streaming' ? renderWriting(key, p) : <ProblemCard key={key} part={p} />;
                  if (p.type === 'tool-study_guide' && p.state === 'input-streaming') return renderWriting(key, p);
                  if (p.type === 'tool-conclude') return <ConcludeCard key={key} part={p} />;
                  if (p.type === 'data-plan-block') return <PlanCard key={key} data={p.data} />;
                  return null;
                })}
                {texts && !(running && mi === lastIdx) && <button type="button" className="sess-copy" onClick={(e) => copyAll(e, texts)} aria-label="Copy this message">Copy</button>}
              </article>
            );
          })}
          {waiting.map((w, i) => (
            <div key={w.turnId} className="sess-user sess-waiting"><span className="sess-pre">{w.text}</span><span className="row-sub">Waiting for a connection. <button type="button" className="btn plain" onClick={() => { const n = waiting.filter((_, k) => k !== i); saveWait(id, n); setWaiting(n); }}>Cancel</button></span></div>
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
      <footer className="sess-dock glass">
        {plan && <button type="button" className="sess-planstrip" onClick={() => setPlanOpen(true)} aria-haspopup="dialog"><span className="num">Step {plan.at + 1} of {plan.nodes.length}</span><span className="sess-plan-title">{plan.current.title}</span><Glyph d="M6 15l6-6 6 6" /></button>}
        {chips.length > 0 && <div className="sess-chips">{chips.map(([label, fn]) => <button key={label} type="button" className="chip" onClick={fn}>{label}</button>)}</div>}
        {pending ? (
          <p className="sess-hint">Answer the question above, or skip it.</p>
        ) : (
          <form className="sess-composer" onSubmit={(e) => { e.preventDefault(); submitText(); }}>
            <label className="visually-hidden" htmlFor="sess-input">Your message</label>
            <textarea
              id="sess-input" rows={1} value={draft} placeholder={placeholder} disabled={running}
              onChange={(e) => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 168)}px`; }}
              onKeyDown={(e) => { if (enterSends(e.nativeEvent ?? e, { anyFine: anyFinePointer() })) { e.preventDefault(); submitText(); } }}
              onPaste={(e) => {
                const t = e.clipboardData?.getData('text/plain') || '';
                if (/!\[\[|\[\[|^---\r?\n/.test(t)) { // notes copied from Obsidian or Notion: tidy them, keep every line break
                  e.preventDefault();
                  const el = e.target; const clean = cleanMarkdown(t);
                  setDraft(el.value.slice(0, el.selectionStart) + clean + el.value.slice(el.selectionEnd));
                }
              }}
            />
            <button type="submit" className="btn primary sess-send" disabled={running || !draft.trim()} aria-label="Send">{running ? '…' : <Icon name="send" />}</button>
          </form>
        )}
      </footer>
      {planOpen && plan && <PlanSheet plan={plan} onClose={() => setPlanOpen(false)} />}
      <SourcesPanel sessionId={id} src={src} getText={sourceText} />
    </>
  );
}
