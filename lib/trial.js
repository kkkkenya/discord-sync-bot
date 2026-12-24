// When a member's free trial ends. The daily job (daily.js), Crux's session (study/server/auth.js) and so every
// "your trial ends" line read it here.
import { EXISTING, TRIAL_DAYS } from './config.js';

// joinedAt: the member's joined_at from Discord. A Date, or null when Discord gave no usable date.
export function trialEnd(joinedAt) {
  const joined = joinedAt ? new Date(joinedAt) : null;
  if (!joined || Number.isNaN(joined.getTime())) return null;
  return joined < EXISTING.cutoff ? EXISTING.deadline : new Date(joined.getTime() + TRIAL_DAYS * 864e5);
}
