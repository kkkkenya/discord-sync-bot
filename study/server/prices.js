// What a call costs, one place (BUILD.md unit `cost`). USD per million tokens: in = fresh input, cacheRead = input
// served from the cache, out = output. Claude cache writes are 1.25x input for the 5-minute TTL and 2x for the
// 1-hour TTL (Anthropic docs, shared/prompt-caching.md). OpenAI caches for free, so it has no write price.
// `check: true` = owner-given figure that must be confirmed against the provider's pricing page before launch.
// Models with no entry here (Gemini, DeepSeek) cost nothing in the ledger: DeepSeek's own cap lives in usage.js.
export const PRICED_ON = '2026-11-29';

const claude = (input, cacheRead, out, extra = {}) => ({ in: input, cacheRead, out, write5m: input * 1.25, write1h: input * 2, ...extra });

export const PRICES = {
  'claude-opus-5-5': claude(4, 0.2, 20),
  'claude-sonnet-5-5': claude(2, 0.1, 10),
  // Haiku 5.5 is $0.50 / $2.50 above 100K prompt tokens (models doc). Cache read above 100K is assumed at the same
  // 1/10 of input; check before relying on it.
  'claude-haiku-5-5': claude(0.1, 0.01, 0.5, { long: { above: 100000, in: 0.5, cacheRead: 0.05, out: 2.5 } }),
  // OpenAI: check before launch.
  'gpt-6.2-sol': { in: 2, cacheRead: 0.1, out: 10, check: true },
  'gpt-6-luna': { in: 0.1, cacheRead: 0.01, out: 0.5, check: true },
};

/** Pure: the prices the app shows, per million tokens, or null for a model with no price. */
export function pricePerM(id) {
  const p = PRICES[id];
  return p ? { input: p.in, output: p.out, cacheRead: p.cacheRead, cacheWrite: p.write5m ?? 0 } : null;
}

/** Pure: Anthropic's usage object as { fresh, write5m, write1h, read, out }. `cache_creation` splits the write by TTL
 * when the reply carries it; otherwise the whole write is priced at the TTL this relay asked for. */
export function claudeUsage(u = {}, ttl = '5m') {
  const write = u.cache_creation_input_tokens || 0;
  const split = u.cache_creation;
  const write5m = split ? split.ephemeral_5m_input_tokens || 0 : ttl === '1h' ? 0 : write;
  const write1h = split ? split.ephemeral_1h_input_tokens || 0 : ttl === '1h' ? write : 0;
  return { fresh: u.input_tokens || 0, write5m, write1h, read: u.cache_read_input_tokens || 0, out: u.output_tokens || 0 };
}

/** Pure: an OpenAI-style usage object (prompt_tokens includes the cached part) as the same shape. */
export function openaiUsage(u = {}) {
  const read = u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
  return { fresh: Math.max(0, (u.prompt_tokens || 0) - read), write5m: 0, write1h: 0, read, out: u.completion_tokens || 0 };
}

/** Pure: USD for one call. 0 for a model with no price. */
export function costOf(id, usage) {
  const p = PRICES[id];
  if (!p || !usage) return 0;
  const prompt = usage.fresh + usage.write5m + usage.write1h + usage.read;
  const rate = p.long && prompt > p.long.above ? { ...p, ...p.long } : p;
  const usd = usage.fresh * rate.in + usage.write5m * (p.write5m ?? rate.in) + usage.write1h * (p.write1h ?? rate.in) + usage.read * rate.cacheRead + usage.out * rate.out;
  return usd / 1e6;
}
