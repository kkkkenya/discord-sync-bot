// Pure composer helpers shared by Study.jsx and Session.jsx.

export const clearsDraft = (input) => (input?.type === 'text' || input?.type === 'thinking')
  && typeof input.text === 'string' && input.text.length > 0;

export const enterSends = (e, { anyFine } = {}) => Boolean(
  e && e.key === 'Enter' && !e.shiftKey && !e.isComposing && anyFine,
);

export const anyFinePointer = () => typeof matchMedia === 'function' && matchMedia('(any-pointer: fine)').matches;
