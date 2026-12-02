// Session logic with no screen in it: the tutor's own pure code (study/tutor/src/src/core, the same files the server
// runs) projects the saved record into what the page draws and finds the pending question and the active problem.
import { projectView } from '../../../tutor/src/src/core/view.ts';
import {
  activeProblemOf, needsContinuation, newAnswerResult, newNextMessage, newThinkingMessage, newUserMessage, pendingQuestionOf, teachPauseLive,
} from '../../../tutor/src/src/core/native-messages.ts';
import { toolQuestionKind } from '../../../tutor/src/src/core/pending.ts';
import {
  buildAnswer, CONFIDENCE_STOPS, DEFAULT_CONFIDENCE_INDEX, dismissedAnswer, normalizeOptions, normalizeQuizType, resolveCorrect, seededRandom, shuffleOptions,
} from '../../../tutor/src/src/core/question-core.ts';
import { parseQuestionInput } from '../../../tutor/src/src/core/tool-parts.ts';
import { derivePlanStatusesLh } from '../../../tutor/src/src/core/contracts/plan.ts';

export { CONFIDENCE_STOPS, DEFAULT_CONFIDENCE_INDEX, dismissedAnswer, toolQuestionKind };

// What the page draws. live: { running, executions: Map, streamingIds: Set } while a turn runs.
export function viewOf(messages, running = false, executions = new Map(), streamingIds = new Set()) {
  return projectView(messages, { executions, inFlight: running, streamingIds });
}

// The question the student has to answer now, and the problem they are working on (practice).
export const pendingOf = (messages) => {
  const p = pendingQuestionOf(messages);
  if (!p) return null;
  const input = parseQuestionInput(p.tool, p.input);
  return input ? { ...p, input } : null;
};
export const problemOf = (messages) => activeProblemOf(messages);
export const canCarryOn = (messages) => needsContinuation(messages);
export const pausedAfterCheck = (messages) => teachPauseLive(messages);

// The question's own data: options shuffled by a seed from the call id (so the right answer's place never gives it away),
// the marking kept apart until the answer is built.
export function questionData(toolCallId, tool, input) {
  const kind = toolQuestionKind(tool);
  const multi = input.multiSelect === true;
  const options = normalizeOptions(input.options ?? []);
  const mode = kind === 'quiz' ? (multi ? 'multi-select' : 'single-select') : kind === 'ask' && options.length ? (multi ? 'multi-select' : 'single-select') : 'text';
  const ordered = kind === 'quiz' && options.length ? shuffleOptions(options, seededRandom(toolCallId)) : options;
  const qd = {
    id: toolCallId, kind, questionType: kind === 'quiz' ? normalizeQuizType(input.type) : undefined,
    question: input.question, context: input.details, mode, options: ordered, createdAt: new Date().toISOString(),
  };
  if (kind === 'quiz') {
    qd.correctIndices = resolveCorrect(input.correctAnswer, ordered).indices;
    qd.explanation = input.explanation;
  }
  if (kind === 'explain') qd.committedAnswer = input.correctAnswer;
  return qd;
}
export const answerFor = (qd, req, tool) => buildAnswer(qd, req, tool);

// The record lines the page adds at once, so the student sees their input before the server answers.
export function optimisticFor(input, pending) {
  if (input.type === 'text') return [newUserMessage(input.text)];
  if (input.type === 'answer') return [newAnswerResult(input.toolCallId, pending?.tool || 'quiz', input.answer)];
  if (input.type === 'thinking') return [newThinkingMessage(input.problemCallId, input.text)];
  if (input.type === 'next') return [newNextMessage('practice')];
  return [];
}

// The plan tree with where the student is: [{ id, title, status }] or null
export function planOf(tree, messages) {
  if (!tree?.nodes?.length) return null;
  const { current, visited } = derivePlanStatusesLh(tree, messages);
  const nodes = tree.nodes.map((n) => ({ id: n.id, title: n.title, summary: n.summary, status: n.id === current ? 'current' : visited.has(n.id) ? 'visited' : 'upcoming' }));
  const at = Math.max(0, nodes.findIndex((n) => n.status === 'current'));
  return { nodes, at, current: nodes[at] };
}

// the last assistant message failed (the tutor could not answer): its plain sentence
export function failedLine(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant') return m.stopReason === 'error' ? (m.errorMessage || "The tutor couldn't answer just now. Send your message again.") : '';
    if (m.role === 'user' || m.role === 'custom') return '';
  }
  return '';
}
