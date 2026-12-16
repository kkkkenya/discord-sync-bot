// Pure helper for streaming tool parts: label, elapsed seconds, and text preview so far.

const QUESTION = /^tool-(question|probe|quiz|explain|recall|ask_user_question)$/;

function labelFor(type) {
  if (type === 'tool-problem') return 'Writing a problem';
  if (QUESTION.test(type || '')) return 'Writing a question';
  if (type === 'tool-study_guide') return 'Writing a study guide';
  return 'Working';
}

function previewFor(input) {
  if (!input || typeof input !== 'object') return '';
  for (const k of ['statement', 'question', 'title']) {
    if (typeof input[k] === 'string' && input[k]) return input[k];
  }
  return '';
}

export function writingLine(part, ms) {
  return {
    label: labelFor(part?.type),
    seconds: Math.max(0, Math.floor((ms || 0) / 1000)),
    preview: previewFor(part?.input),
  };
}
