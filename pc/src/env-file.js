// Settings in pc/.env that setup-keys.js doesn't ask about (OLLAMA_URL, SORT_MODEL, MAX_FILE_MB…): kept as they are.
export function otherLines(env, written) {
  const done = new Set(written.map((l) => l.split('=')[0]));
  return Object.entries(env).filter(([k]) => !done.has(k)).map(([k, v]) => `${k}=${v}`);
}
