import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

// The questions, in the server's order (server/intake.js QUESTIONS). Short copy here so the screen needs no round trip.
const ASKS = [
  { id: 'units', ask: 'Which units are you studying this semester?', hint: 'Tick the ones you want a plan for.' },
  { id: 'dates', ask: 'When is the next CAT or exam for each unit?', hint: 'Leave one empty if you do not know yet.' },
  { id: 'hours', ask: 'How many hours a day can you study, and on which days?', hint: '' },
  { id: 'confidence', ask: 'How sure are you of each topic?', hint: 'Be honest. Stuck topics get your first sessions.' },
  { id: 'goal', ask: 'What are you aiming for?', hint: '' },
  { id: 'material', ask: 'What do you have to study from?', hint: '' },
  { id: 'style', ask: 'How do you learn best?', hint: '' },
  { id: 'data', ask: 'How much data can you use?', hint: '' },
];
const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const HOURS = [0.5, 1, 2, 3, 4, 6];
const LEVELS = [['solid', 'Solid'], ['shaky', 'Shaky'], ['stuck', 'Stuck']];
const CHOICES = {
  goal: [['pass', 'A pass', 'Get through safely'], ['B', 'A B', 'Solid marks'], ['A', 'An A', 'Top of the class']],
  material: [['hub', 'Hub files', 'My unit has files on the Hub'], ['own', 'My own notes', 'Lecture notes or books I have'], ['none', 'Nothing yet', 'Start from the topics']],
  style: [['example-first', 'A worked example first', 'See it done, then try'], ['questions-first', 'Questions first', 'Try, then get explained'], ['explanation-first', 'An explanation first', 'Understand, then practise']],
  data: [['low', 'Not much', 'Short sessions, few pages'], ['normal', 'Plenty', 'No need to hold back']],
};
const TOPICS_SHOWN = 10;

const isoOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

// One option button (radio or checkbox look, one tap)
function Choice({ on, role = 'radio', onClick, label, sub }) {
  return (
    <button type="button" role={role} aria-checked={on} className="startchoice" onClick={onClick}>
      <b>{label}</b>{sub && <span className="row-sub">{sub}</span>}
    </button>
  );
}

// #/intake: one question a screen, every one skippable. Then up to three follow-ups, then the plan is made.
export default function Intake({ s, refresh, done }) {
  const units = s.data.units;
  const [n, setN] = useState(0); // 0..7 the fixed questions, 8 the follow-ups, 9 making the plan
  const [a, setA] = useState(() => ({
    units: units.map((u) => u.code),
    dates: Object.fromEntries(units.filter((u) => isoOk(u.catDate)).map((u) => [u.code, u.catDate])),
    hours: { perDay: 2, days: ['mon', 'tue', 'wed', 'thu', 'fri'] },
    confidence: {},
  }));
  const [follow, setFollow] = useState([]);
  const [fi, setFi] = useState(0);
  const [replies, setReplies] = useState([]);
  const [wait, setWait] = useState('');
  const [problem, setProblem] = useState('');
  const head = useRef(null);
  useEffect(() => { head.current?.focus(); }, [n, fi, wait]);

  const set = (k, v) => setA((x) => ({ ...x, [k]: v }));
  const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const picked = a.units || [];

  const makePlan = async (extra) => {
    setProblem(''); setWait('plan');
    try {
      await api('POST', 'intake/plan', { answers: a, extra });
      await refresh();
      done();
    } catch (e) { setProblem(e.message); setWait('plan-failed'); }
  };
  const askFollowUps = async () => {
    setProblem(''); setWait('questions');
    try {
      const r = await api('POST', 'intake/questions', { answers: a });
      if (r.questions?.length) { setFollow(r.questions); setFi(0); setReplies([]); setWait(''); setN(8); } else await makePlan([]);
    } catch (e) { setProblem(e.message); setWait('questions-failed'); }
  };

  const next = () => { if (n < 7) setN(n + 1); else askFollowUps(); };
  const skip = () => {
    // a skipped question leaves its answer out
    if (ASKS[n]) setA((x) => { const y = { ...x }; delete y[ASKS[n].id]; return y; });
    next();
  };
  const reply = (text) => {
    const all = [...replies, text.trim() ? `${follow[fi]} ${text.trim()}` : ''];
    setReplies(all);
    if (fi + 1 < follow.length) setFi(fi + 1); else makePlan(all.filter(Boolean));
  };

  if (wait === 'questions' || wait === 'plan') {
    return (
      <div className="stack">
        <header className="page-head"><h1 ref={head} tabIndex={-1}>{wait === 'plan' ? 'Making your plan' : 'One moment'}</h1><p role="status">{wait === 'plan' ? 'Putting your weeks together. This takes about 20 seconds.' : 'Reading your answers.'}</p></header>
        <div className="skeleton" style={{ height: 96 }} /><div className="skeleton" style={{ height: 56 }} />
      </div>
    );
  }
  if (wait.endsWith('failed')) {
    const plan = wait === 'plan-failed';
    return (
      <div className="stack">
        <header className="page-head"><h1 ref={head} tabIndex={-1}>That did not work</h1></header>
        <p className="notice bad" role="alert">{problem}</p>
        <div className="actions start">
          <button type="button" className="btn primary" onClick={() => (plan ? makePlan(replies.filter(Boolean)) : askFollowUps())}>Try again</button>
          {!plan && <button type="button" className="btn" onClick={() => makePlan([])}>Make the plan without them</button>}
        </div>
      </div>
    );
  }

  if (n === 8) {
    return <FollowUp key={fi} q={follow[fi]} i={fi} total={follow.length} head={head} onNext={reply} />;
  }

  const q = ASKS[n];
  const body = (() => {
    if (q.id === 'units') {
      return units.length ? (
        <div className="startchoices" role="group" aria-label="Your units">
          {units.map((u) => (
            <Choice key={u.code} role="checkbox" on={picked.includes(u.code)} label={u.code} sub={u.title}
              onClick={() => set('units', toggle(picked, u.code))} />
          ))}
        </div>
      ) : <p className="row-sub">Pick your units first, then come back.</p>;
    }
    if (q.id === 'dates') {
      return (
        <div className="stack-s">
          {picked.map((c) => (
            <label key={c} className="field">{c} · {units.find((u) => u.code === c)?.title}
              <input type="date" value={a.dates?.[c] || ''} onChange={(e) => set('dates', { ...a.dates, [c]: e.target.value })} />
            </label>
          ))}
        </div>
      );
    }
    if (q.id === 'hours') {
      return (
        <div className="stack">
          <div role="radiogroup" aria-label="Hours a day" className="startchoices">
            {HOURS.map((h) => <Choice key={h} on={a.hours?.perDay === h} label={`${h} ${h === 1 ? 'hour' : 'hours'}`} onClick={() => set('hours', { ...a.hours, perDay: h })} />)}
          </div>
          <div role="group" aria-label="Study days" className="startchoices">
            {DAYS.map(([id, name]) => <Choice key={id} role="checkbox" on={(a.hours?.days || []).includes(id)} label={name} onClick={() => set('hours', { ...a.hours, days: toggle(a.hours?.days || [], id) })} />)}
          </div>
        </div>
      );
    }
    if (q.id === 'confidence') {
      return (
        <div className="stack">
          {picked.map((c) => {
            const topics = s.data.topics.filter((t) => t.unit === c).slice(0, TOPICS_SHOWN);
            return (
              <section key={c} className="stack-s" aria-label={`${c} topics`}>
                <h3 className="num">{c}</h3>
                {!topics.length && <p className="row-sub">No topics listed for this unit yet.</p>}
                {topics.map((t) => (
                  <fieldset key={t.id} className="stack-s" style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend>{t.name}</legend>
                    <div className="startchoices" role="radiogroup" aria-label={t.name} style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
                      {LEVELS.map(([id, name]) => (
                        <Choice key={id} on={a.confidence?.[c]?.[t.name] === id} label={name}
                          onClick={() => set('confidence', { ...a.confidence, [c]: { ...a.confidence?.[c], [t.name]: id } })} />
                      ))}
                    </div>
                  </fieldset>
                ))}
              </section>
            );
          })}
        </div>
      );
    }
    return (
      <div className="startchoices" role="radiogroup" aria-label={q.ask}>
        {CHOICES[q.id].map(([id, label, sub]) => <Choice key={id} on={a[q.id] === id} label={label} sub={sub} onClick={() => set(q.id, id)} />)}
      </div>
    );
  })();

  return (
    <div className="stack">
      <header className="page-head">
        <p className="row-sub num">Question {n + 1} of {ASKS.length}</p>
        <h1 ref={head} tabIndex={-1}>{q.ask}</h1>
        {q.hint && <p>{q.hint}</p>}
      </header>
      {problem && <p className="notice bad" role="alert">{problem}</p>}
      <section className="card stack">{body}</section>
      <div className="actions start">
        <button type="button" className="btn primary" onClick={next}>{n === 7 ? 'Finish' : 'Next'}</button>
        <button type="button" className="btn" onClick={skip}>Skip</button>
        {n > 0 && <button type="button" className="btn plain" onClick={() => setN(n - 1)}>Back</button>}
      </div>
    </div>
  );
}

// One follow-up question about the student's own answers
function FollowUp({ q, i, total, head, onNext }) {
  const [text, setText] = useState('');
  return (
    <div className="stack">
      <header className="page-head">
        <p className="row-sub num">Follow-up {i + 1} of {total}</p>
        <h1 ref={head} tabIndex={-1}>{q}</h1>
      </header>
      <section className="card stack">
        <label className="field">Your answer
          <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 300))} rows={3} placeholder="A few words is enough" />
        </label>
      </section>
      <div className="actions start">
        <button type="button" className="btn primary" onClick={() => onNext(text)}>{i + 1 === total ? 'Make my plan' : 'Next'}</button>
        <button type="button" className="btn" onClick={() => onNext('')}>Skip</button>
      </div>
    </div>
  );
}
