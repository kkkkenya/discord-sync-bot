// Two different model families solve the same question without seeing each other's answer (22 Dec 2026), before Crux
// marks a student against an AI key. The answers are compared in code (gold.js), by the caller.
import { bothReady, onlyProvider, PROVIDERS, provider } from './ai.js';
import { requestScope } from './store.js';
import { bump } from './usage.js';

/** { first, second }: second is null when only one solver could be asked (one key, the month's DeepSeek budget is used,
 * the day's second solves are used up, or one of them failed). Then the answer stays 'not checked'. */
export async function solvePair(solve, args, { ready = bothReady, take = bump } = {}) {
  const user = requestScope()?.user;
  if (!ready() || (user && !(await take(user, 'verify')).ok)) return { first: await solve(args), second: null };
  const order = [provider(), ...PROVIDERS.filter((p) => p !== provider())];
  const out = await Promise.allSettled(order.map((p) => onlyProvider(p, () => solve(args))));
  const done = out.filter((x) => x.status === 'fulfilled').map((x) => x.value);
  if (!done.length) throw out[0].reason;
  return { first: done[0], second: done[1] || null };
}
