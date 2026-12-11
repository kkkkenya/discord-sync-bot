// Entry of the server bundle (tutor/dist/server.js). U1 part of the contract: agentFor, fauxEngine, MemoryChatStore.
// runTurn / relayEngine / evidenceFrom (U7) are re-exported at the bottom.
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import units from "../../../lib/units.json";
import { createPracticeAgent, createProberAgent, createTeacherAgent } from "../src/src/agent/teacher-agent.ts";
import { createProberTools, createTeacherTools } from "../src/src/agent/tools.ts";
import { practiceTools } from "../src/src/agent/tools/practice.ts";
import { hasProbeDone } from "../src/src/core/native-messages.ts";
import { MemoryChatStore } from "./memory-store.ts";
import { noteWeakSpotTool } from "./weak-spot-tool.ts";

export { MemoryChatStore };

export type AgentKind = "prober" | "teacher" | "practice";

export type FauxStep = { text: string } | { tool: { name: string; args: unknown } } | { error: string };

/** A scripted pi engine for tests and recorded fixtures: one step is one model reply, no network. */
export function fauxEngine(steps: FauxStep[]): { model: any; streamFn: any } {
	const faux = createFauxCore({});
	faux.setResponses(
		steps.map((s) => {
			if ("text" in s) return fauxAssistantMessage([fauxText(s.text)]);
			if ("tool" in s) return fauxAssistantMessage([fauxToolCall(s.tool.name, s.tool.args as any)], { stopReason: "toolUse" });
			return fauxAssistantMessage([], { stopReason: "error", errorMessage: s.error });
		}),
	);
	return { model: faux.getModel(), streamFn: faux.streamSimple };
}

/** Tools that need a laptop (fixplan-j D10). They are stubs in this bundle; this keeps them out of every registry. */
const LAPTOP_ONLY = new Set([
	"read", "ls", "find", "grep", "run_code", "research", "demo", "visual", "pdf",
	"solution_page", "show_image", "hub_files", "hub_download", "send_to_user",
	"list_sessions", "list_propositions", "unavailable_on_web",
]);

function webTools(registry: Record<string, any>): Record<string, any> {
	return Object.fromEntries(Object.entries(registry).filter(([name, tool]) => tool && !LAPTOP_ONLY.has(name)));
}

export function kindOf(record: { kind?: string; messages: any[] }): AgentKind {
	if (record.kind === "practice") return "practice";
	return hasProbeDone(record.messages ?? []) ? "teacher" : "prober";
}

const UNIT_TITLE = new Map<string, string>(
	(units as Array<{ codes: string[]; title: string }>).flatMap((u) => u.codes.map((c) => [c.toUpperCase(), u.title] as const)),
);

function formatUnit(unit: string | null | undefined): string | undefined {
	const code = unit?.trim();
	if (!code) return undefined;
	const title = UNIT_TITLE.get(code.toUpperCase());
	return title ? `${code} ${title}` : code;
}

/** Build the right agent for a saved record, with the web's tool set. `hub` is reserved for U7's hub tools. */
export function agentFor({ record, engine, hub: _hub, store: given, unit }: { record: any; engine?: { model: any; streamFn: any }; hub?: unknown; store?: MemoryChatStore; unit?: string | null }) {
	const kind = kindOf(record);
	const store = given ?? new MemoryChatStore(record);
	const chatId = record.id as string;
	const fullUnit = formatUnit(unit);
	const opts: any = { engine: engine ?? fauxEngine([]), chatId, messages: record.messages ?? [], ...(fullUnit ? { unit: fullUnit } : {}) };
	const jobStore = { createJob: () => { throw new Error("Jobs are not available on the web."); } } as any;
	let tools: Record<string, any>;
	let agent: any;
	if (kind === "practice") {
		tools = webTools(practiceTools({ chatId, chatStore: store as any }));
		agent = createPracticeAgent({ chatId, chatStore: store as any }, { ...opts, tools });
	} else if (kind === "teacher") {
		const ctx = { chatId, chatStore: store as any, jobStore, spawn: () => {} };
		tools = webTools(createTeacherTools(ctx as any));
		agent = createTeacherAgent(ctx as any, { ...opts, tools });
	} else {
		const ctx = { chatId, chatStore: store as any, deliver: () => {}, jobStore, spawn: () => {} };
		tools = webTools(createProberTools(ctx as any));
		// The prober factory has no tools override: switch the laptop-only tools off through the toggles instead.
		const off = Object.fromEntries([...LAPTOP_ONLY].map((n) => [n, false]));
		agent = createProberAgent(ctx as any, { ...opts, toolToggles: off });
	}
	// every agent can log a weak spot the learner says out loud (fixplan-j section 12); the prober has no tools override, so add it to the live agent
	agent.state.tools = [...agent.state.tools, noteWeakSpotTool];
	tools = { ...tools, note_weak_spot: noteWeakSpotTool };
	return { kind, tools: Object.keys(tools), systemPrompt: agent.state.systemPrompt as string, agent, store };
}

export { applyDismiss, runTurn, sourcesSegment, STOP_LINE, TurnInputError } from "./turn.ts";
export { relayEngine, toCruxModel } from "./relay-model.ts";
export { evidenceFrom } from "./evidence.ts";
