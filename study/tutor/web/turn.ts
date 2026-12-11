// One tutor turn on the server (fixplan-j §2, D3, D4, D6): the serverless version of the Harness chat-handler.
// The route loads the session into a MemoryChatStore; runTurn turns the input into record appends, saves them first
// (write-ahead), runs the agent for one turn, streams the Harness events, and writes the turn into the store.
// The route saves the store to the database. Nothing here outlives the call.
import { ChatInputError, dismissAppends, inputAppends, parseChatInput, parseDismissInput, retryDrops } from "../src/src/core/input-events.ts";
import { hasUnresolvedQuestion } from "../src/src/core/native-messages.ts";
import { collectToolCallIds, ToolCallIdUniquifier } from "../src/src/server/pi/call-ids.ts";
import { newMessageId } from "../src/src/core/native-messages.ts";
import { QUESTION_TOOLS } from "../src/src/core/pending.ts";
import { planBlocksFor } from "../src/src/core/plan-blocks.ts";
import { agentFor } from "./server.ts";
import type { MemoryChatStore } from "./memory-store.ts";

/** A bad input (an answer with no question waiting, empty text...): the route turns it into a 400. */
export const TurnInputError = ChatInputError;

export const STOP_LINE = "That step took too long; send your message again to carry on.";
const GENERIC_ERROR = "The tutor couldn't answer just now. Send your message again.";
const UPDATE_MS = 100; // at most one streamed snapshot per window; message_end always carries the whole message
const SOURCE_CHARS = 120000; // all the source text one session puts in the prompt

export interface TurnSource { name: string; text: string }

export interface RunTurnArgs {
	store: MemoryChatStore;
	chatId: string;
	unit?: string | null;
	input: unknown;
	engine: { model: any; streamFn: any; lastError?: () => string | null };
	maxCalls?: number;
	/** Wall-clock limit: the turn stops here and saves what it has (Vercel ends the function at 300 s). */
	deadlineMs?: number;
	/** Each event of the Harness wire (the slim message_update, app `error`). */
	onEvent: (event: any) => void;
	/** Called once the input is valid and saved into the store, before any model call. The route writes it to the database. */
	onAccepted?: () => Promise<void> | void;
}

/** Pure: the prompt segment for a session's own material (hub files, pasted notes); null when there is none. */
export function sourcesSegment(sources: readonly TurnSource[] | undefined): string | null {
	if (!sources?.length) return null;
	let room = SOURCE_CHARS;
	const parts: string[] = [];
	for (const s of sources) {
		if (room <= 0) break;
		const full = String(s.text ?? "");
		const text = full.slice(0, room);
		room -= text.length;
		parts.push(`### ${s.name}\n\n${text}${text.length < full.length ? "\n\n[The rest of this document is not shown.]" : ""}`);
	}
	return [
		"## Session source material",
		"",
		"This session was started from the material below (the learner's own files and Hub files). It is the curriculum. You cannot open files; everything you may use is here.",
		"",
		"- **Read all of it before anything else**, then probe and plan. Its topics, structure and depth define what this lesson covers.",
		"- The learner's goal is a lens, not the syllabus: use it to judge emphasis and depth, never to bring in material they did not add.",
		"- **Probe their understanding of the material's topics**: strands come from the material, and the map locates their edge within them.",
		"- **Plan and teach through the material** in its own order when it has one, at the pace and depth probing showed.",
		"- **Reference the material directly.** Whenever a step, formula, definition or worked example comes from it, say where: the document's name (the ### heading below) and its page ([p. N] markers, where present), section or heading, for example \"EMM 302 notes, p. 14, Shear force\". Quote a short line when the exact wording matters, so the learner can find the place in their own copy.",
		"- Stay honest to the text: teach what it says, and say so plainly when a question reaches beyond it.",
		"",
		...parts,
	].join("\n");
}

/** Pure: a key-free line for the log. */
const redact = (text: string): string => text
	.replace(/Bearer\s+[\w.~+/=-]+/gi, "Bearer [key]")
	.replace(/\bsk-[\w-]{8,}/g, "[key]")
	.replace(/\bAIza[\w-]{20,}/g, "[key]")
	.replace(/((?:api[_-]?)?key[=:]\s*)[\w.-]{8,}/gi, "$1[key]");

const EMPTY_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

/** The Harness persistTurn (src/server/turn-service.ts), copied here because that file also imports the desktop's
 * extraction and settings code. Same rules: stamp ids, never save a question's placeholder result, add plan blocks. */
function persistTurn(store: MemoryChatStore, chatId: string, baseCount: number, turnMessages: readonly any[]): any[] {
	const record = store.getChat(chatId);
	if (!record) throw new Error(`Session not found: ${chatId}`);
	const stamped: any[] = [];
	for (const m of turnMessages.slice(baseCount)) {
		if (m.role === "toolResult" && (QUESTION_TOOLS as readonly string[]).includes(m.toolName) && !m.isError) continue;
		stamped.push(m.id ? m : { ...m, id: newMessageId() });
	}
	const blocks = planBlocksFor(record.messages, stamped, record.tree, [...record.messages, ...stamped]);
	store.saveMessages(chatId, [...record.messages, ...stamped, ...blocks]);
	return stamped;
}

export async function runTurn({ store, chatId, unit, input, engine, maxCalls = 6, deadlineMs = 270_000, onEvent, onAccepted }: RunTurnArgs): Promise<{ status: "done" | "stopped" | "error"; calls: number }> {
	const record = store.getChat(chatId);
	if (!record) throw new TurnInputError("Unknown session");
	// 1. the input as record appends: a bad one throws TurnInputError before anything is saved
	const parsed = parseChatInput(input);
	const omit = parsed.type === "retry" ? retryDrops(record.messages) : new Set<string>(); // the retry's temporary history only
	const appends = inputAppends(record, parsed);
	const merged = [...record.messages, ...appends];
	// 2. write-ahead: the learner's input is saved before any model is asked
	store.saveMessages(chatId, merged);
	await onAccepted?.();
	// an answer that leaves a sibling question waiting makes no turn (the Harness's parallel-question gate)
	if (parsed.type === "answer" && hasUnresolvedQuestion(merged)) return { status: "done", calls: 0 };

	// 3. the agent, from the record, with a streamFn that counts model calls
	const agentMessages = omit.size ? merged.filter((m: any) => !omit.has(m.id)) : merged;
	const base = agentMessages.length;
	let calls = 0;
	const endAt = Date.now() + deadlineMs; // no model call starts after the deadline either
	let stopped = false;
	let cutoff = -1;
	let agent: any;
	const nonSystem = () => agent.state.messages.filter((m: any) => m.role !== "system");
	const guarded = {
		...engine,
		streamFn: (model: any, context: any, options: any) => {
			if (calls >= maxCalls || Date.now() >= endAt) {
				// the 7th call: end the turn here. The call itself starts with an aborted signal and is dropped below.
				stopped = true;
				cutoff = nonSystem().length;
				agent.abort();
			} else calls += 1;
			return engine.streamFn(model, context, options);
		},
	};
	const built = agentFor({ unit, record: { ...store.record, messages: agentMessages }, engine: guarded, store });
	agent = built.agent;
	const segment = sourcesSegment((store.record as any).sources);
	const head = agent.state.messages[0];
	if (segment && head?.role === "system" && typeof head.content === "string") {
		agent.state.messages = [{ ...head, content: `${head.content}\n\n---\n\n${segment}` }, ...agent.state.messages.slice(1)];
	}

	// 4. run it and stream: ids made unique as the Harness does, one slim snapshot per window
	const plain = (): string => engine.lastError?.() || GENERIC_ERROR;
	const scrub = (m: any): any => (m?.role === "assistant" && m.errorMessage ? { ...m, errorMessage: plain() } : m);
	const uniq = new ToolCallIdUniquifier(new Set(collectToolCallIds(merged)));
	let lastUpdate = 0;
	agent.subscribe((raw: any) => {
		if (stopped) return;
		const e: any = uniq.event(raw);
		if (e.type === "agent_end") return; // sent once, last, with the saved messages
		if (e.type === "message_update") {
			const now = Date.now();
			if (now - lastUpdate < UPDATE_MS) return;
			lastUpdate = now;
			onEvent({ type: "message_update", message: scrub(e.message) });
			return;
		}
		if (e.message) onEvent({ ...e, message: scrub(e.message) });
		else onEvent(e);
	});
	let failed: unknown = null;
	// the deadline: same ending as the call limit (the stop line, everything before it kept)
	const deadline = setTimeout(() => {
		if (stopped) return;
		stopped = true;
		cutoff = nonSystem().length;
		agent.abort();
	}, deadlineMs);
	try {
		await agent.continue();
	} catch (err) {
		failed = err;
		console.error(`[tutor ${chatId}] agent loop failed:`, redact(err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err)));
		onEvent({ type: "error", errorText: plain() });
	}
	clearTimeout(deadline);

	// 5. settle: what this turn made, past the temporary prefix, into the store
	const raw = uniq.remapSettled(nonSystem()) as any[];
	for (const m of raw.slice(base)) {
		if (m?.role === "assistant" && m.stopReason === "error") console.error(`[tutor ${chatId}] model error:`, redact(String(m.errorMessage ?? "")).slice(0, 600));
	}
	let turnMessages = raw.map(scrub);
	if (stopped) {
		const model = engine.model ?? {};
		const line = { role: "assistant", content: [{ type: "text", text: STOP_LINE }], api: model.api, provider: model.provider, model: model.id, usage: EMPTY_USAGE, stopReason: "stop", timestamp: Date.now() };
		turnMessages = [...turnMessages.slice(0, cutoff), line];
		onEvent({ type: "message_start", message: line });
		onEvent({ type: "message_end", message: line });
	}
	const stamped = persistTurn(store, chatId, base, turnMessages);
	onEvent({ type: "agent_end", messages: stamped });
	const last = stamped.filter((m: any) => m.role === "assistant").at(-1) as any;
	const status = stopped ? "stopped" : failed || last?.stopReason === "error" ? "error" : "done";
	return { status, calls };
}

/** A dismissal (the learner skips a question or discards a problem): record appends only, no model call (fixplan-j §2). */
export function applyDismiss(store: MemoryChatStore, chatId: string, input: unknown): void {
	const record = store.getChat(chatId);
	if (!record) throw new TurnInputError("Unknown session");
	const appends = dismissAppends(record, parseDismissInput(input));
	store.saveMessages(chatId, [...record.messages, ...appends]);
}
