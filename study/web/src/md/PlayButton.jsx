import { useEffect, useRef, useState } from 'react';

// Play / Pause for a slider that can run by itself (a crank angle), about 24 steps a second.
export function PlayButton({ label, onStep }) {
  const [on, setOn] = useState(false);
  const step = useRef(onStep);
  step.current = onStep;
  useEffect(() => {
    if (!on) return undefined;
    let last = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      if (now - last >= 40) { step.current(now - last); last = now; }
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [on]);
  return <button type="button" className="md-fbd-play" aria-pressed={on} aria-label={`${on ? 'Pause' : 'Play'} ${label}`} onClick={() => setOn(!on)}>{on ? 'Pause' : 'Play'}</button>;
}
