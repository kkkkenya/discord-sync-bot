// Preloaded into every bot the supervisor starts (node --import). The supervisor holds each bot's stdin open; when the
// pipe closes (a stop, a restart, or the supervisor being killed) the bot ends too, so none is left running unseen.
// A bot that has things to finish first listens for 'supervisor-gone' and exits itself; it gets 10 s.
if (process.env.SUPERVISED) {
  let gone = false;
  const stop = () => {
    if (gone) return;
    gone = true;
    setTimeout(() => process.exit(0), 10000).unref();
    if (!process.emit('supervisor-gone')) process.exit(0);
  };
  process.stdin.on('error', stop).on('end', stop).on('close', stop).resume();
  process.stdin.unref?.();
}
