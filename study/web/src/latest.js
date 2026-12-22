// const ask = latest(); const current = ask(); … if (current()) show(reply): a slower, older reply is ignored.
export function latest() {
  let n = 0;
  return () => { const mine = ++n; return () => mine === n; };
}
