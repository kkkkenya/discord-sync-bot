// Keeps libsignal's console output out of the log: it prints whole session objects, private keys included, and a stack
// trace for every message it can't read. The first words stay; the objects and stacks go.
const NOISY = /^(Closing session|Opening session|Removing old closed session|Session already closed|Session error)/;

export function quiet(target = console) {
  for (const level of ['info', 'warn', 'error']) {
    const print = target[level].bind(target);
    target[level] = (...args) => (typeof args[0] === 'string' && NOISY.test(args[0]) ? print(args[0].replace(/:\s*$/, '')) : print(...args));
  }
}
