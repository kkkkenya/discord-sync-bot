// Strengths and weaknesses on Insights: the chart itself comes from the Harness (tutor/src), so both apps show the same.
import { useEffect, useState } from 'react';
import { SkillChart } from '../../tutor/src/components/skill-chart.tsx';
import { api } from './api.js';

export default function Strengths({ s }) {
  const [p, setP] = useState(null);
  useEffect(() => { api('GET', 'progress').then(setP).catch(() => {}); }, [s]);
  if (!p) return null;
  return (
    <section className="card skills" aria-labelledby="skills-title">
      <h2 id="skills-title">Your strengths and weaknesses</h2>
      <SkillChart data={p} />
      {p.strongest && <p className="row-sub">Each score is how often that skill held up in the answers you checked, out of 100.</p>}
    </section>
  );
}
