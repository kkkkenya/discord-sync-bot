// Runs the due jobs, each once a day however many schedulers there are (GitHub Actions and the PC).
export async function runDue(due, day, { jobs, claim, release, load, store, log = console.error }) {
  const sent = [], waiting = [];
  let failed = false;
  for (const job of due) {
    const key = `claim:${job}:${day}`;
    if (!await claim(key)) continue; // another run has it
    try {
      if (await jobs[job]() === false) { await release(key); waiting.push(job); continue; } // not ready: the next run tries again
    } catch (e) {
      await release(key).catch(() => {});
      failed = true;
      log(`${job} failed: ${e.message}`); // nothing went out (jobs don't throw after posting): the next run tries again
      continue;
    }
    sent.push(job); // it is out: from here the claim is kept, whatever fails, so it can't go out twice
    try {
      const latest = await load('done', {}); // re-read: another run may have finished a different job meanwhile
      latest[job] = day;
      await store('done', latest);
    } catch (e) {
      failed = true;
      log(`${job} was posted, but couldn't be marked done: ${e.message}`);
    }
  }
  return { sent, waiting, failed };
}
