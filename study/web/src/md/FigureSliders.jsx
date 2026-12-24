import { useEffect, useRef, useState } from 'react';
import { LessonSlider } from '../../../tutor/src/components/lesson-slider.tsx';
import { fromTrack, reached, settle, toTrack } from '../../../tutor/src/lib/slider/value.ts';
import { sig } from '../../../tutor/src/lib/mechanics/scene.ts';
import { PlayButton } from './PlayButton.jsx';
import { showFbd } from './render.js';

// Sliders under a drawn figure. Moving one solves and redraws in the browser, with no model call. The slider itself,
// its marks and its "Try this" lines are the Harness's own files; this only lays them out.
const SWEEP_MS = 4000; // one full sweep of a slider that plays
const num = (v) => sig(Math.abs(v) < 1e-9 ? 0 : v).replace('-', '−');

export default function FigureSliders({ spec, onFigure, bindReset }) {
  const [values, setValues] = useState({});
  const [active, setActive] = useState();
  const [last, setLast] = useState(() => showFbd(spec));
  const [bad, setBad] = useState(false);

  const now = useRef({}); // the values a playing slider steps from, ahead of React's next render

  const change = (key, next) => {
    const v = { ...now.current, [key]: typeof next === 'function' ? next(now.current[key]) : next };
    now.current = v;
    const f = showFbd(spec, v, `fbdlive${Math.random().toString(36).slice(2, 7)}`);
    setActive(key); setValues(v); setBad(!f.ok);
    if (f.ok) { setLast(f); onFigure(f, true); }
  };
  useEffect(() => {
    bindReset(() => {
      const f = showFbd(spec);
      now.current = {};
      setValues({}); setActive(undefined); setBad(false); setLast(f); onFigure(f, false);
    });
  });

  const { controls, watch } = last;
  const moved = controls.some((c) => values[c.key] !== undefined && values[c.key] !== c.value);
  const lesson = controls.find((c) => c.key === active) ?? controls.find((c) => !c.more);
  const done = lesson && reached(lesson, values[lesson.key] ?? lesson.value);
  const slider = (c) => (
    <LessonSlider key={c.key} control={c} value={values[c.key] ?? c.value} onChange={(v) => change(c.key, v)}>
      {c.play && <PlayButton label={c.label} onStep={(dt) => change(c.key, (v) => {
        const t = toTrack(c, v ?? c.value) + dt / SWEEP_MS;
        return settle({ ...c, marks: undefined }, fromTrack(c, t > 1 ? t - 1 : t), c.min);
      })} />}
    </LessonSlider>
  );
  const extra = controls.filter((c) => c.more);
  return (
    <>
      {bad && <p className="md-fbd-note" role="alert">This setting can't be solved. Showing the last figure that could.</p>}
      {lesson?.try && lesson.notice && (
        <div className="md-fbd-hint" aria-live="polite">
          <p>{done ? 'What to notice' : 'Try this'}</p>
          <p>{done ? lesson.notice : lesson.try}
            {!done && lesson.goal !== undefined && <button type="button" onClick={() => change(lesson.key, lesson.goal)}>Show me</button>}
          </p>
        </div>
      )}
      {controls.filter((c) => !c.more).map(slider)}
      {extra.length > 0 && <details className="md-fbd-more"><summary>More to change</summary>{extra.map(slider)}</details>}
      {watch.length > 0 && (
        <dl className="md-fbd-results">
          {watch.map((w) => (
            <div key={w.key}>
              <dt>{w.name}</dt>
              <dd>{num(w.now)}{w.unit ? ` ${w.unit}` : ''}</dd>
              <dd className="was">{!moved || !Number.isFinite(w.was) ? '' : num(w.now) === num(w.was) ? 'no change' : `was ${num(w.was)}`}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}
