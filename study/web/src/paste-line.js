// What "Paste a paper" says when it is done, from the server's reply: { added: [questions] }.
export function pastedLine({ added = [] } = {}) {
  return `${added.length} question${added.length === 1 ? '' : 's'} added.`;
}
