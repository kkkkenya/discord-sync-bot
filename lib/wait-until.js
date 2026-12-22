// Discord wants an answer within 3 seconds; slower work carries on after it. Vercel keeps the function alive for a
// promise handed to waitUntil (what @vercel/functions does, without the dependency).
export function waitUntil(promise) {
  const context = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
  if (!context?.waitUntil) return false;
  context.waitUntil(promise);
  return true;
}
