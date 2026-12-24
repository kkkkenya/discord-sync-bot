// "How was the paper?": opens on Today, once, the first time a student is back after a CAT or exam.
import { useState } from 'react';
import { api } from './api.js';
import { go as goTo, href } from './route.js';
import Sheet from './Sheet.jsx';

const HOW = [['good', 'Good'], ['okay', 'Okay'], ['hard', 'Hard']];
const dateText = (iso) => new Date(`${iso}T12:00:00+03:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Nairobi' });

export default function AfterExam({ exam, setUnit, refresh, notify }) {
  const [how, setHow] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false); // closed at once, even when the answer waits for a connection
  const save = async (answer, share) => {
    if (busy) return;
    setBusy(true);
    try {
      await api('POST', 'exams', { unit: exam.unit, date: exam.date, how: answer, note });
      if (share) { setUnit(exam.unit); goTo(href('add-to-hub')); }
      setGone(true);
      await refresh();
    } catch (e) { notify(e.message); }
    setBusy(false);
  };
  if (gone) return null;
  return (
    <Sheet
      title={`How was ${exam.unit}?`}
      onClose={() => save(how || 'skipped', false)}
      footer={(
        <div className="actions">
          <button type="button" className="btn plain" disabled={busy} onClick={() => save(how || 'skipped', false)}>{how ? 'Save' : 'Not now'}</button>
          <button type="button" className="btn primary" disabled={busy || !how} onClick={() => save(how, true)}>Share the paper</button>
        </div>
      )}
    >
      <div className="after-exam">
        <p className="row-sub">{exam.title ? `${exam.title}, ` : ''}{dateText(exam.date)}</p>
        <div className="segmented" role="group" aria-label="How it went">
          {HOW.map(([id, label]) => <button key={id} type="button" aria-pressed={how === id} onClick={() => setHow(id)}>{label}</button>)}
        </div>
        <label className="field">What came up? <span className="hint">(optional, only you see this)</span>
          <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <p className="row-sub">Got the question paper? A photo or PDF of it helps the next class revise.</p>
      </div>
    </Sheet>
  );
}
