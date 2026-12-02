// The pi engine that reaches the hosted models through the relay's own code (fixplan-j D7, §3.6), built like the
// desktop's crux-hosted.ts: an openai-completions model whose requests go to a custom `fetch`. That fetch does not
// touch the network; it hands the request body to `call(purpose, body, signal)` (relayCall in production).
// The first model call of the engine is the turn's 'answer' (counted once the relay accepts it); every later call is a
// 'step' (same model, not counted). Build one engine per turn.
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";

export type RelayPurpose = "answer" | "step";
export type RelayCall = (purpose: RelayPurpose, body: any, signal?: AbortSignal) => Promise<Response>;

export interface RelayModel { id: string; name?: string; context_length?: number; max_tokens?: number; image?: boolean; reasoning?: boolean }

// DeepSeek Flash is every plan's first model (owner, 2026-11-20); the relay checks the plan and falls back by itself.
const FIRST: RelayModel = { id: "deepseek-flash", name: "DeepSeek Flash", context_length: 131072, max_tokens: 32768, image: false, reasoning: true };

/** Pure: a relay model entry as a pi model (the same shape as crux-hosted.ts toCruxModels). */
export function toCruxModel(m: RelayModel, baseUrl = "https://crux.invalid/api/ai/v1"): any {
	return {
		id: m.id,
		name: m.name || m.id,
		api: "openai-completions",
		provider: "crux",
		baseUrl,
		reasoning: m.reasoning === true,
		input: m.image ? ["text", "image"] : ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: m.context_length && m.context_length > 0 ? m.context_length : 131072,
		maxTokens: m.max_tokens && m.max_tokens > 0 ? m.max_tokens : 8192,
		type: "chat",
	};
}

export function relayEngine({ call, model = FIRST }: { user?: { id: string; tier: string }; call: RelayCall; model?: RelayModel }) {
	const api = openAICompletionsApi();
	let counted = false; // an 'answer' until the relay has accepted one
	let lastError: string | null = null;
	const relayFetch = async (_url: unknown, init: any): Promise<Response> => {
		const body = JSON.parse(String(init?.body ?? "{}"));
		const res = await call(counted ? "step" : "answer", body, init?.signal);
		if (res.ok) counted = true;
		else lastError = await res.clone().json().then((j: any) => (typeof j?.error?.message === "string" ? j.error.message : null), () => null);
		return res;
	};
	return {
		model: toCruxModel(model),
		level: "low",
		streamFn: (m: any, context: any, options: any) => api.streamSimple(m, context, { ...options, apiKey: "crux-relay", fetch: relayFetch as any }),
		/** The plain sentence the relay last gave for a refused call (classify() text), for the student. */
		lastError: () => lastError,
	};
}
