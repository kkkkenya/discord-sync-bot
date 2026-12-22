// A start-up step that throws ("fetch failed" just after the PC wakes) must end the process: left running it does
// nothing, and the supervisor (ops/supervise.js, which backs off between tries) only restarts what has exited.
export const exitOnFail = (start, exit = process.exit) => async (...args) => {
  try {
    await start(...args);
  } catch (e) {
    console.error('Start-up failed:', e);
    exit(1);
  }
};
