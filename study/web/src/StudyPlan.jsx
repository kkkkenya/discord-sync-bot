import { useState } from 'react';
import { api } from './api.js';
import { href } from './route.js';
import { createSession } from './StartStudying.jsx';

const weekText = (iso) => new Date(`${iso}T12:00:00+03:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Nairobi' });

// The first step not started (same rule as server/intake.js nextStep)
export function nextPlanStep(plan, started = []) {
  const done = new Set(started);
  for (const w of plan?.weeks || []) for (const st of w.steps || []) if (!done.has(st.id)) return st;
  return null;
}

// Open a session for a plan step and mark the step started. Returns the session id.
export async function startPlanStep(step) {
  const id = await createSession({ kind: step.kind, title: `${step.unit}: ${step.topic}`.slice(0, 80), unit: step.unit, topic: step.topic, sources: [], planStepId: step.id });
  try { await api('POST', 'intake/started', { id: step.id }); } catch { /* the session is open; the step just stays "next" */ }
  return id;
}

// #/plan: the weeks and their steps. Start opens a session.
export default function StudyPlan({ s, refresh, go }) {
  const plan = s.data.studyPlan;
  const started = new Set(s.data.startedSteps || []);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const next = nextPlanStep(plan, [...started]);

  const start = async (step) => {
    setProblem(''); setBusy(step.id);
    try {
      const id = await startPlanStep(step);
      await refresh();
      go(href('session', id));
    } catch { setProblem("Couldn't start the session. Check your connection and try again in a moment."); }
    setBusy('');
  };

  if (!plan?.weeks?.length) {
    return (
      <div className="empty">
        <h1>No study plan yet</h1>
        <p className="row-sub">Answer a few questions and Crux makes you a week-by-week plan.</p>
        <a className="btn primary" href={href('intake')}>Make my plan</a>
      </div>
    );
  }
  return (
    <div className="stack">
      <header className="page-head"><h1>Your study plan</h1><p>Each step opens a session. Do them in order, or pick any.</p></header>
      {problem && <p className="notice bad" role="alert">{problem}</p>}
      {plan.weeks.map((w) => (
        <section key={w.start} aria-labelledby={`wk-${w.start}`}>
          <h2 className="list-title" id={`wk-${w.start}`}>Week of {weekText(w.start)}</h2>
          <div className="list">
            {w.steps.map((st) => {
              const was = started.has(st.id);
              return (
                <div key={st.id} className="list-row">
                  <span className="row-main">
                    <span><b className="num">{st.unit}</b> · {st.topic}</span>
                    <span className="row-sub">{st.kind === 'practice' ? 'Practice' : 'Learn'} · {st.minutes} min · {st.why}</span>
                  </span>
                  {was && <span className="badge">Started</span>}
                  <button type="button" className={`btn${next?.id === st.id ? ' primary' : ''}`} disabled={!!busy} onClick={() => start(st)}
                    aria-label={`${was ? 'Open again' : 'Start'}: ${st.unit} ${st.topic}`}>{busy === st.id ? 'Starting…' : was ? 'Again' : 'Start'}</button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      <p><a className="btn plain" href={href('intake')}>Redo my plan</a></p>
    </div>
  );
}
