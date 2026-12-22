// The timed paper in progress, kept on this device: a phone that kills the tab, or a reload, must not lose answers.
import { currentUser } from './device.js';

const KEY = (unit) => `crux-mock:${currentUser()}:${unit}`;

// draft: { mock, answers, startedAt, duration }
export function saveDraft(draft) {
  try { localStorage.setItem(KEY(draft.mock.unit), JSON.stringify(draft)); } catch { /* private window */ }
}
export function clearDraft(unit) {
  try { localStorage.removeItem(KEY(unit)); } catch { /* private window */ }
}
// done: the account's mocks; one of them with answers means this paper was already submitted
export function loadDraft(unit, done = []) {
  try {
    const d = JSON.parse(localStorage.getItem(KEY(unit)));
    if (!d?.mock?.questions || !Array.isArray(d.answers)) return null;
    if (done.some((m) => m.id === d.mock.id && m.answers?.length)) { clearDraft(unit); return null; }
    return d;
  } catch { return null; }
}
export const timeLeft = (d, now = Date.now()) => d.duration - (now - d.startedAt);
