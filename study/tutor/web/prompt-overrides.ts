// Web-side prompt edits (fixplan-j D10, D13). The Harness prompts name tools the web agents do not have (laptop
// files, run_code, jobs, hub, solution pages, images). The synced copy is never edited, so each fragment that
// leans on those tools is dropped here (null), or edited by a function that takes the original text.
type Edit = null | ((text: string) => string);

/** Cut everything from the line that starts with `marker` to the end of the file. */
const cutFrom = (marker: string): Edit => (text) => {
	const i = text.indexOf(marker);
	return i < 0 ? text : text.slice(0, i).trimEnd() + "\n";
};

export const PROMPT_OVERRIDES: Record<string, Edit> = {
	"shared/10-voice.md": (text) =>
		text.replace(
			/^- No switching to English\.[^\r\n]*$/m,
			"- Write in English. Switch language only when the learner writes a whole sentence in another language, and then reply in that language. A topic name, a formula or a quoted file in another language is not a cue.",
		),
	"shared/30-learner-files.md": null,
	"shared/35-study-hub.md": null,
	"shared/38-programming.md": null,
	"teacher/40-jobs.md": null,
	"teacher/50-demos.md": null,
	"teacher/55-images.md": null,
	// A weak spot the learner says out loud is logged with note_weak_spot (every agent), then the session carries on.
	"shared/40-formatting.md": (text) =>
		`${text.trimEnd()}

When the learner says they are weak on, unsure about, or want to revise a topic (\"I'm weak on torsion\", \"I always get sign conventions wrong\"), call \`note_weak_spot\` with their unit, the topic in their words and the level (shaky or stuck), then carry on with what you were doing.
`,
	// The marking scheme as a saved HTML page needs solution_page; the worked-solution format stays.
	"shared/36-marking-scheme.md": cutFrom("**A marking scheme or a solution to keep**"),
	"shared/34-figures.md": (text) =>
		text.replace(
			/Use the `visual` tool only for a shape the spec does not cover \(frames, mechanisms, several bodies joined\)\./,
			"For a shape the spec does not cover (frames, mechanisms, several bodies joined), draw the closest fbd block and describe the rest in words.",
		),
	"prober/10-probe-doctrine.md": (text) =>
		text.replace(
			/If he references a local file, the `read` tool can inspect it directly; PDFs go through the `pdf` tool \(cited brief\); `research` sparingly — probing is measurement, not exploration\./,
			"If he mentions a file or a source, ask him to paste or describe the part that matters. Probing is measurement, not exploration.",
		),
};
