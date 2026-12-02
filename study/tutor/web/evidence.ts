// Breakpoint evidence from a tutor session (fixplan-j §3.8, D9): each graded check the learner answered and each
// practice verdict becomes one attempt on the session's unit and topic. No new scores. The server (tutor-routes.js)
// turns these into the attempts the student document already keeps (server/practice.js shape).
export interface Evidence {
	unit: string;
	topic: string;
	correct: boolean;
	/** The Breakpoint layer a miss points at, when the tutor named a mistake type; absent otherwise. */
	layer?: "why" | "how" | "do";
	source: "check" | "practice";
}

const GRADED = new Set(["quiz", "probe", "explain", "recall"]);
// the practice miss classes (tools/practice.ts conclude) -> the layer they point at
const LAYER_OF_MISS: Record<string, "why" | "how" | "do"> = {
	cue: "why", discrimination: "why", structural: "why", execution: "do", careless: "do",
};

const textOf = (m: any): string => (Array.isArray(m?.content) ? m.content.map((c: any) => (c?.type === "text" ? c.text : "")).join("") : "");

/** A graded check result: the tool's own reply carries `correct: true|false` when the learner answered it. */
function checkOutcome(m: any): boolean | null {
	if (m?.role !== "toolResult" || m.isError || !GRADED.has(m.toolName)) return null;
	if (m.details?.dismissed || m.details?.dontKnow) return null;
	try {
		const body = JSON.parse(textOf(m));
		if (body?.dismissed || body?.dontKnow) return null;
		return typeof body?.correct === "boolean" ? body.correct : null;
	} catch {
		return null;
	}
}

export function evidenceFrom(messages: readonly any[], { unit, topic }: { unit?: string | null; topic?: string | null }): Evidence[] {
	if (!unit || !topic) return [];
	const out: Evidence[] = [];
	for (const m of messages) {
		const correct = checkOutcome(m);
		if (correct !== null) out.push({ unit, topic, correct, source: "check" });
		if (m?.role !== "assistant") continue;
		for (const c of m.content ?? []) {
			if (c?.type !== "toolCall" || c.name !== "conclude") continue;
			const outcome = c.arguments?.outcome;
			if (outcome === "dismissed" || !outcome) continue; // synthesized when a problem is discarded: no evidence
			const right = outcome === "solved" || outcome === "solvedWithHints";
			const layer = right ? undefined : LAYER_OF_MISS[String(c.arguments?.missClass)];
			out.push({ unit, topic, correct: right, ...(layer && { layer }), source: "practice" });
		}
	}
	return out;
}
