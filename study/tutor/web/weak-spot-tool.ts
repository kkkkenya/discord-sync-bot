// The note_weak_spot tool (fixplan-j section 12): the learner says where they are weak, the tutor logs it and carries
// on. The tool only answers; the server (tutor-routes.js evidenceRecorder) turns the call into a Breakpoint
// self-rating through evidenceFrom, so a model never writes the student's document.
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";

const input = Type.Object({
	unit: Type.String({ description: "The unit code the topic belongs to, as the learner named it (for example EMM 302). Use the session's unit when they did not say." }),
	topic: Type.String({ description: "The topic or skill, in the learner's own words (for example torsion, sign conventions in shear force diagrams)." }),
	level: Type.Union([Type.Literal("shaky"), Type.Literal("stuck")], { description: "shaky: can do some of it but unsure. stuck: cannot do it." }),
});

export const noteWeakSpotTool: AgentTool<typeof input> = {
	name: "note_weak_spot",
	label: "note_weak_spot",
	description:
		"Log a weak spot. Call it whenever the learner says they are weak on, unsure about, or want to revise a topic " +
		"(\"I'm weak on torsion\", \"I always get sign conventions wrong\"), then carry on with what you were doing. " +
		"Do not ask permission and do not announce it at length.",
	parameters: input,
	executionMode: "sequential",
	execute: async (_toolCallId, args) => ({
		content: [{ type: "text", text: `Logged as a weak spot: ${args.topic} (${args.unit}).` }],
		details: null,
	}),
};
