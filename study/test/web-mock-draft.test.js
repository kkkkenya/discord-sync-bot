// A timed paper's answers survive a reload (audit 5: H4).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { saveDraft, loadDraft, clearDraft, timeLeft } = await import('../web/src/mock-draft.js');

const draft = { mock: { id: 'm1', unit: 'EMM 302', questions: [{ q: 'a', marks: 10 }] }, answers: ['half an answer'], startedAt: 1000, duration: 60000 };

test('a saved paper comes back with its answers and clock', () => {
  saveDraft(draft);
  assert.deepEqual(loadDraft('EMM 302', []), draft);
  assert.equal(loadDraft('EMM 303', []), null);
  assert.equal(timeLeft(draft, 31000), 30000);
  clearDraft('EMM 302');
  assert.equal(loadDraft('EMM 302', []), null);
});

test('a paper already submitted elsewhere is not restored', () => {
  saveDraft(draft);
  assert.equal(loadDraft('EMM 302', [{ id: 'm1', answers: [{ user: 'x' }] }]), null);
});

test('another account does not see it', () => {
  store.set('crux-user', 'alice');
  saveDraft(draft);
  store.set('crux-user', 'bob');
  assert.equal(loadDraft('EMM 302', []), null);
});
