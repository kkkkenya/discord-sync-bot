// Web seam for src/agent/prompt-segments.ts. The Harness reads its prompt files from disk through PATHS.root; the
// bundle carries them inside (virtual:tutor-prompts, written by tools/build-tutor.js), with the web edits from
// ../prompt-overrides.ts applied. Same composition order and practice allow-list as the original.
import FILES from "virtual:tutor-prompts";
import { PROMPT_OVERRIDES } from "../prompt-overrides.ts";

type PromptAgent = "prober" | "teacher" | "practice";
interface PromptSegmentInfo {
	path: string;
	sourceText: string;
	overrideText: string | null;
	enabled: boolean;
	shared: boolean;
}

const FRAGMENT_RE = /^\d{2}-.+\.md$/;
const PRACTICE_SHARED_FRAGMENTS = ["10-voice.md", "15-accuracy.md", "16-mental-model.md", "34-figures.md", "38-programming.md", "40-formatting.md"];
const files = FILES as Record<string, string>;

function textFor(path: string): string | null {
	const original = files[path] ?? null;
	if (original === null || !(path in PROMPT_OVERRIDES)) return original;
	const edit = PROMPT_OVERRIDES[path];
	return edit === null ? null : edit(original);
}

export function listSourceSegments(agent: PromptAgent): Array<{ path: string; shared: boolean; file: string }> {
	const out: Array<{ path: string; shared: boolean; file: string }> = [];
	if (agent !== "practice") out.push({ path: "system-prompt.md", shared: true, file: "system-prompt.md" });
	const own = Object.keys(files).filter((p) => p.startsWith(`${agent}/`) && FRAGMENT_RE.test(p.slice(agent.length + 1))).sort();
	for (const p of own) out.push({ path: p, shared: false, file: p });
	const shared = Object.keys(files)
		.filter((p) => p.startsWith("shared/") && FRAGMENT_RE.test(p.slice(7)) && (agent !== "practice" || PRACTICE_SHARED_FRAGMENTS.includes(p.slice(7))))
		.sort();
	for (const p of shared) out.push({ path: p, shared: true, file: p });
	return out;
}

export function effectivePromptSegments(agent: PromptAgent, _switches: Record<string, boolean>): PromptSegmentInfo[] {
	return listSourceSegments(agent).map((s) => ({
		path: s.path,
		sourceText: textFor(s.path) ?? "",
		overrideText: null,
		enabled: false,
		shared: s.shared,
	}));
}

export function readPromptFile(rel: string): string | null {
	return Object.hasOwn(files, rel) ? textFor(rel) : null;
}

export function readPromptOverride(_segmentPath: string): string | null {
	return null;
}

export function allSegmentPaths(): string[] {
	return [...new Set((["prober", "teacher", "practice"] as const).flatMap((a) => listSourceSegments(a).map((s) => s.path)))].sort();
}
