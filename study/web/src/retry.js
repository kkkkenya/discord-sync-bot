// Calls fn again after each wait while it fails; the last error is thrown.
export async function retry(fn, waits = [500, 1500, 4000]) {
  for (const wait of waits) {
    try { return await fn(); } catch { await new Promise((ok) => setTimeout(ok, wait)); }
  }
  return fn();
}
