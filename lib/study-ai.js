// The owner's AI for friends' Study Desks (through the gateway): Gemini with GEMINI_API_KEY from Vercel's settings.
// The same request shape Study Desk's structured() uses: { schema, system, content, maxTokens, media }.
const MODEL = process.env.STUDY_AI_MODEL || 'gemini-4-hydrogen'; // since 2026-11-26
// Hydrogen is often busy ("high demand"): 3.8 Flash, then 3.5 Flash Lite, each on its own quota
const CHAIN = [MODEL, 'gemini-3.8-flash', 'gemini-3.5-flash-lite'].filter((m, n, all) => all.indexOf(m) === n);
// Gemini 4 thinks on HIGH unless told, and thinking counts toward maxOutputTokens: short answers came back cut off
const thinking = (m) => (/^gemini-4/.test(m) ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {});

// Gemini's responseSchema rejects additionalProperties, so strip it
const geminiSchema = (s) => (Array.isArray(s) ? s.map(geminiSchema)
  : s && typeof s === 'object' ? Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'additionalProperties').map(([k, v]) => [k, geminiSchema(v)])) : s);

// api/study.js gets 60 seconds (vercel.json): the models share them, and each keeps time back for the ones after it
const TOTAL_MS = 52000;
const RESERVE_MS = 10000;

export async function hubAI({ schema, system, content, maxTokens = 4000, media = [] }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error('The Study Hub’s AI isn’t set up yet. Use your own key in Settings for now.'), { status: 503 });
  const body = (model) => JSON.stringify({
    systemInstruction: { parts: [{ text: String(system || '') }] },
    contents: [{ role: 'user', parts: [...media.map((m) => ({ inlineData: { mimeType: m.mime, data: m.data } })), { text: String(content || '') }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: geminiSchema(schema), temperature: 0.2, maxOutputTokens: Math.min(Number(maxTokens) || 4000, 8000), ...thinking(model) },
  });
  const deadline = Date.now() + TOTAL_MS;
  let last;
  for (const [k, model] of CHAIN.entries()) {
    const wait = deadline - Date.now() - RESERVE_MS * (CHAIN.length - 1 - k);
    if (wait < 1000) continue;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: body(model), signal: AbortSignal.timeout(wait) }).catch((e) => ({ ok: false, status: 504, json: async () => ({ error: { message: e.message } }) }));
    const d = await r.json().catch(() => ({}));
    if (r.ok) {
      const text = d.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('');
      if (!text) throw Object.assign(new Error('The AI gave no answer. Try again.'), { status: 502 });
      return { result: JSON.parse(text), tokens: d.usageMetadata?.totalTokenCount || 0 };
    }
    last = Object.assign(new Error(`Gemini ${r.status}: ${d.error?.message || 'request failed'}`), { status: r.status === 429 ? 503 : 502 });
    if (![429, 500, 502, 503, 504].includes(r.status)) break;
  }
  throw last;
}
