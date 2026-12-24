// The small cards on Today: the trial's last days, a past-paper question to try, and the study room in the evening.
import { useEffect, useState } from 'react';
import { PLANS_URL, TRIAL_KEEPS, trialDay, trialLine, trialView } from '../../tutor/src/lib/crux-trial.ts';
import { api } from './api.js';
import { joinRoom, useFocus } from './focus-store.js';
import { href } from './route.js';
import { Icon } from './icons.jsx';
import { QuestionBox } from './Rich.jsx';

const SEEN = 'crux-trial-note';
export function TrialNote({ user }) {
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem(SEEN); } catch { return null; } });
  const v = trialView(user);
  if (!v?.soon || (seen === trialDay() && v.days > 0)) return null; // the last day's note stays
  const later = () => { try { localStorage.setItem(SEEN, trialDay()); } catch { /* private window */ } setSeen(trialDay()); };
  return (
    <section className="card" aria-label="Your free trial">
      <h2 className="card-title">{trialLine(v)}</h2>
      <p className="row-sub">{TRIAL_KEEPS}</p>
      <div className="actions start">
        <a className="btn" href={PLANS_URL} target="_blank" rel="noopener noreferrer">See the plans</a>
        {v.days > 0 && <button type="button" className="btn plain" onClick={later}>Not now</button>}
      </div>
    </section>
  );
}

const figureNote = 'This question uses a figure or table. Open the paper to see it.';
export const metaOf = (q) => [q.unit, q.source, `Question ${q.number}`];

// One real question from the student's own papers. "Try it" opens it in Practise, where the answer is checked.
export function TryQuestion({ go }) {
  const [turn, setTurn] = useState(0);
  const [q, setQ] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    setBusy(true);
    api('GET', `try?turn=${turn}`).then((r) => { if (on) setQ(r.question); }).catch(() => {}).finally(() => { if (on) setBusy(false); });
    return () => { on = false; };
  }, [turn]);
  if (!q) return null;
  return (
    <div>
      <h2 className="list-title" id="try-title">Can you do this one?</h2>
      <section className="card try-card" aria-labelledby="try-title" aria-busy={busy}>
        <QuestionBox text={q.text} meta={metaOf(q)} marks={q.marks} label="Past paper" />
        {q.figure && <p className="row-sub">{figureNote}</p>}
        <div className="actions start">
          <button type="button" className="btn" onClick={() => go('practice', { unit: q.unit, topicId: q.topicId || undefined, questionId: q.id })}>Try it</button>
          <button type="button" className="btn plain" disabled={busy} onClick={() => setTurn(turn + 1)}>Another one</button>
        </div>
      </section>
    </div>
  );
}

const hourNow = () => Number(new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Nairobi' })) % 24;
export const isNight = (h = hourNow()) => h >= 19 || h < 4;

// Evenings: the always-open study room, one tap away
export function StudyTonight() {
  const st = useFocus();
  const [here, setHere] = useState(null);
  const show = isNight() && !st.room;
  useEffect(() => { if (show) api('GET', 'focus?unit=hub').then((r) => setHere(r.room ?? null)).catch(() => {}); }, [show]);
  if (!show) return null;
  return (
    <section className="card room-row" aria-label="Study with others tonight">
      <span className="row-main"><b>Study with others tonight</b><span className="row-sub">The study room is open. {here > 0 ? <><span className="num">{here}</span> {here === 1 ? 'person is' : 'people are'} in it now.</> : 'Everyone works on one past-paper question per block.'}</span></span>
      <button type="button" className="btn" onClick={() => { joinRoom('hub'); location.hash = href('focus'); }}>Join</button>
    </section>
  );
}

// In a public room: the question everyone taking this unit is on. It changes with the room's clock, so nobody hosts.
export function RoomQuestion({ room, unit, go, onBreak }) {
  const [pick, setPick] = useState(unit);
  const [r, setR] = useState(null);
  const [problem, setProblem] = useState('');
  useEffect(() => { // onBreak flips at each end of a block: ask again then
    let on = true;
    api('GET', `try?room=${room}${pick ? `&unit=${encodeURIComponent(pick)}` : ''}`).then((x) => { if (on) { setR(x); setProblem(''); } }).catch((e) => { if (on) setProblem(e.message); });
    return () => { on = false; };
  }, [room, pick, onBreak]);
  const q = r?.question;
  return (
    <section className="card try-card" aria-label="The room's question">
      <div className="card-head">
        <h2 className="card-title">{onBreak ? 'Check your answer' : "This block's question"}</h2>
        {r?.units?.length > 1 && (
          <select className="num" aria-label="Unit" value={r.unit || ''} onChange={(e) => setPick(e.target.value)}>
            {r.units.map((u) => <option key={u.code} value={u.code}>{u.code}</option>)}
          </select>
        )}
      </div>
      {problem && <p className="row-sub" role="status">{problem}</p>}
      {!r && !problem && <div className="skeleton" style={{ height: 96 }} />}
      {r && !q && <p className="row-sub">No past-paper question to show for {r.unit || 'your units'} yet. Pick another unit, or work on your own notes.</p>}
      {q && (
        <>
          <QuestionBox text={q.text} meta={metaOf(q)} marks={q.marks} label="Past paper" />
          {q.figure && <p className="row-sub">{figureNote}</p>}
          <p className="row-sub">{onBreak ? 'Break time. Check what you got before the next question starts.' : `Everyone here doing ${q.unit} has this question. The next one starts with the next block.`}</p>
          <div className="actions start">
            <button type="button" className="btn" onClick={() => go('practice', { unit: q.unit, topicId: q.topicId || undefined, questionId: q.id })}>{onBreak ? 'Check my answer' : 'Answer it'}</button>
          </div>
        </>
      )}
    </section>
  );
}
