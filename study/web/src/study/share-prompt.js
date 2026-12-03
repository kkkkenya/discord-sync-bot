// When to invite a student to share their own notes with the Hub, and what to say. Pure, so it can be tested.
export const SNOOZE_DAYS = 3;

export const snoozeUntil = (now) => now + SNOOZE_DAYS * 864e5;

// only after the student added their own file; never for Premium, while snoozed, or twice in one session
export const shouldPrompt = ({ addedOwnFile, premium, snoozedUntil, shownThisSession, now }) =>
  Boolean(addedOwnFile) && !premium && !shownThisSession && !(Number(snoozedUntil) > now);

export function promptText({ count, goal }) {
  const n = Math.max(0, Number(count) || 0);
  return `You added your own notes. Share ${goal} files with the Hub this semester and Crux is Premium for you until exams end. You've shared ${n}.`;
}
