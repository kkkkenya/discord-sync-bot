import Intake from './Intake.jsx';
import StudyPlan from './StudyPlan.jsx';
import { go as goHash, href } from './route.js';

// The two pages App.jsx routes to: #/intake and #/plan. Kept in one file so App.jsx needs only one import.
export function IntakePage({ s, refresh }) {
  return <Intake s={s} refresh={refresh} done={() => goHash(href('plan'))} />;
}

export function PlanPage({ s, refresh }) {
  return <StudyPlan s={s} refresh={refresh} go={goHash} />;
}
