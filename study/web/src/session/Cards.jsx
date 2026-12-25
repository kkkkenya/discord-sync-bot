import { useMemo, useState } from 'react';
import Markdown from '../md/Markdown.jsx';
import { repairLatex } from '../../../tutor/src/src/core/math-delims.ts';
import { askedText, questionFigureSvg } from '../../../tutor/src/lib/mechanics/question-figure.ts';

// tool text from the model: LaTeX eaten by JSON escapes put back (fixplan-j §15)
const fix = (s) => (typeof s === 'string' ? repairLatex(s) : s);
// a question's figure (hand-drawn SVG or a figure spec Crux draws) as an image, so model SVG can never run script
// solved: the question is answered, so the figure may show the values Crux worked out
function QuestionFigure({ figure, solved = false }) {
  const svg = typeof figure === 'string' ? questionFigureSvg(figure, solved) : null;
  if (!svg) return null;
  return <img className="sess-qfig" alt="Figure for this question" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />;
}
import { answerFor, CONFIDENCE_STOPS, DEFAULT_CONFIDENCE_INDEX, questionData } from './model.js';

// The tutor's question, the answered question, the practice problem and its conclusion, the student's own working,
// and the plan the tutor drew. Each returns one card; Session.jsx decides which parts to draw.

const LETTERS = 'ABCDEFGHIJ';
const TITLES = { probe: 'Quick check', quiz: 'Check', recall: 'In your words', explain: 'In your words', ask_user_question: 'A question' };

// ---- a question waiting for an answer ----
export function QuestionCard({ pending, onAnswer, onSkip, disabled }) {
  const { toolCallId, tool, input } = pending;
  const qd = useMemo(() => questionData(toolCallId, tool, input), [toolCallId, tool, input]);
  const text = qd.mode === 'text';
  const multi = qd.mode === 'multi-select';
  const [picked, setPicked] = useState([]);
  const [other, setOther] = useState('');
  const [otherOn, setOtherOn] = useState(false);
  const [answer, setAnswer] = useState('');
  const [why, setWhy] = useState('');
  const [conf, setConf] = useState(DEFAULT_CONFIDENCE_INDEX);
  const [touched, setTouched] = useState(false);
  const graded = qd.kind === 'quiz' || qd.kind === 'explain';
  const askOptions = qd.kind === 'ask' && qd.options.length > 0;
  const ready = text ? answer.trim().length > 0 : picked.length > 0 || (otherOn && other.trim().length > 0);

  const pick = (i) => {
    setOtherOn(false);
    setPicked((p) => (multi ? (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]) : [i]));
  };
  const send = (dontKnow) => {
    const req = {
      dontKnow, values: dontKnow ? [] : picked.map((i) => qd.options[i].value),
      other: !dontKnow && otherOn ? other : undefined,
      text: !dontKnow && text ? answer : undefined,
      thinking: !text && !dontKnow ? why.trim() || undefined : undefined,
      confidence: graded && !dontKnow ? CONFIDENCE_STOPS[conf] : undefined,
      confidenceTouched: graded && !dontKnow ? touched : undefined,
    };
    onAnswer(answerFor(qd, req, tool));
  };
  return (
    <section className="sess-card sess-question" aria-label="Question for you">
      <p className="sess-eyebrow">{TITLES[tool] || 'Question'}</p>
      <Markdown text={askedText(fix(qd.question))} className="sess-qtext" />
      <QuestionFigure figure={input?.figure} />
      {qd.context && <Markdown text={fix(qd.context)} className="sess-qmore" />}
      {text ? (
        <label className="sess-field">
          <span className="sr-only">Your answer</span>
          <textarea rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Write your answer here" disabled={disabled} />
        </label>
      ) : (
        <div className="sess-options" role={multi ? 'group' : 'radiogroup'} aria-label="Answers">
          {qd.options.map((o, i) => (
            <button key={o.value + i} type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={picked.includes(i)} className="sess-option" disabled={disabled} onClick={() => pick(i)}>
              <span className="sess-letter" aria-hidden="true">{LETTERS[i]}</span>
              <span className="sess-option-text"><Markdown text={fix(o.label)} />{o.description && <Markdown text={fix(o.description)} className="sess-option-more" />}</span>
            </button>
          ))}
          {askOptions && (
            <div className="sess-option other" data-on={otherOn || undefined}>
              <label className="sess-field">
                <span>Something else</span>
                <input type="text" value={other} disabled={disabled} onFocus={() => { setOtherOn(true); if (!multi) setPicked([]); }} onChange={(e) => { setOther(e.target.value); setOtherOn(true); }} placeholder="Type your own answer" />
              </label>
            </div>
          )}
        </div>
      )}
      {!text && qd.kind === 'quiz' && (
        <details className="sess-why">
          <summary>Add your reasoning</summary>
          <textarea rows={3} value={why} onChange={(e) => setWhy(e.target.value)} aria-label="Your reasoning" disabled={disabled} />
        </details>
      )}
      {graded && (
        <label className="sess-conf">
          <span>How sure are you? <b className="num">{CONFIDENCE_STOPS[conf]}%</b></span>
          <input type="range" min="0" max={CONFIDENCE_STOPS.length - 1} step="1" value={conf} disabled={disabled} onChange={(e) => { setConf(Number(e.target.value)); setTouched(true); }} aria-label="How sure are you, as a percentage" aria-valuetext={`${CONFIDENCE_STOPS[conf]} percent`} />
        </label>
      )}
      <div className="sess-actions">
        <button type="button" className="btn primary" disabled={!ready || disabled} onClick={() => send(false)}>Answer</button>
        {graded && <button type="button" className="btn" disabled={disabled} onClick={() => send(true)}>I don't know</button>}
        <button type="button" className="btn plain" disabled={disabled} onClick={onSkip}>Skip</button>
      </div>
    </section>
  );
}

// ---- a question that has been answered ----
export function AnsweredCard({ part }) {
  const a = part.output;
  if (!a || typeof a !== 'object') return null;
  // the question and the chosen options carry the tutor's maths ($x$), so they go through Markdown;
  // what the student typed is shown as typed
  if (a.dismissed) return <Markdown text={`Skipped: ${fix(a.questionText || '')}`} className="sess-line" />;
  const picked = !a.dontKnow && !a.text;
  const mine = a.dontKnow ? "I don't know" : a.text || [...(a.answers || []).map((x) => `${LETTERS[x.index - 1] || x.index}. ${x.label}`), a.other].filter(Boolean).join(picked ? '\n\n' : '\n');
  const verdict = a.kind === 'quiz' ? (a.dontKnow ? 'bad' : a.correct ? 'good' : 'bad') : '';
  const predict = a.questionType === 'predict';
  return (
    <section className="sess-card sess-answered" aria-label="Your answer">
      <p className="sess-eyebrow">
        {TITLES[a.tool] || 'Your answer'}
        {verdict && <span className={`chip ${verdict}`}>{a.dontKnow ? 'Not known' : a.correct ? 'Correct' : 'Not quite'}</span>}
      </p>
      <Markdown text={fix(a.questionText)} className="sess-qtext" />
      <QuestionFigure figure={part.input?.figure} solved />
      <div className="sess-mine"><span className="row-sub">You said</span>{picked ? <Markdown text={fix(mine)} className="sess-picked" /> : <span className="sess-pre">{mine}</span>}</div>
      {a.kind === 'quiz' && a.explanation && (predict
        ? <details className="sess-why"><summary>Why</summary><Markdown text={fix(a.explanation)} /></details>
        : <Markdown text={fix(a.explanation)} className="sess-explain" />)}
    </section>
  );
}

// ---- practice ----
export function ProblemCard({ part }) {
  const i = part.input || {};
  const statement = typeof i.statement === 'string' ? i.statement : '';
  const reference = typeof i.reference === 'string' ? i.reference : '';
  return (
    <section className="sess-card sess-problem" aria-label="Problem">
      <p className="sess-eyebrow">Problem</p>
      <Markdown text={askedText(fix(statement))} />
      {reference.trim() && <details className="sess-why"><summary>Reference</summary><Markdown text={fix(reference)} /></details>}
    </section>
  );
}

const OUTCOME = { solved: ['Solved', 'good'], solvedWithHints: ['Solved with hints', 'warn'], movedOn: ['Moved on', ''], surrendered: ['Gave up', 'bad'], dismissed: ['Skipped', ''] };
export function ConcludeCard({ part }) {
  const i = part.input || {};
  const outcome = typeof i.outcome === 'string' ? i.outcome : '';
  if (outcome === 'dismissed') return <p className="sess-line">Problem skipped.</p>;
  const verdict = typeof i.verdict === 'string' ? i.verdict : '';
  const reveal = typeof part.reveal === 'string' ? part.reveal : typeof i.solutionReveal === 'string' ? i.solutionReveal : '';
  const [label, tone] = OUTCOME[outcome] || ['', ''];
  return (
    <section className="sess-card sess-conclude" aria-label="Result">
      <p className="sess-eyebrow">Result {label && <span className={`chip ${tone}`}>{label}</span>}</p>
      {verdict && <Markdown text={fix(verdict)} />}
      {reveal && <details className="sess-why" open><summary>Model solution</summary><Markdown text={fix(reveal)} /></details>}
    </section>
  );
}

// the student's working, as they sent it
export function ThinkingBubble({ data }) {
  if (!data?.text) return null;
  return <div className="sess-user sess-working"><span className="sess-eyebrow">Your working</span><span className="sess-pre">{data.text}</span></div>;
}

export function PlanCard({ data }) {
  if (!data?.nodes?.length) return null;
  return (
    <section className="sess-card sess-plan" aria-label="Study plan">
      <p className="sess-eyebrow">Plan for this session</p>
      <ol className="sess-steps">
        {data.nodes.map((n) => <li key={n.id} data-status={n.id === data.current ? 'current' : n.status}>{n.title}</li>)}
      </ol>
    </section>
  );
}
