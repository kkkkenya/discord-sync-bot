// The page's side and the worker's side of one code run, without the worker itself, so the tests can check both.

// Sends msg to a fresh worker. The worker says { ready } once its engine has loaded; only then does the run's own
// limit start, so a slow download is not taken for a loop.
export function runWorker(w, msg, { limit = 3000, loadLimit = 90000 } = {}) {
  return new Promise((resolve) => {
    let timer;
    const end = (result) => { clearTimeout(timer); w.terminate(); resolve(result); };
    const fail = (message) => end({ out: '', error: { line: null, type: 'Error', message } });
    timer = setTimeout(() => fail("The code engine didn't download in time. Check your connection and run it again."), loadLimit);
    w.onmessage = ({ data }) => {
      if (data.ready) { clearTimeout(timer); timer = setTimeout(() => end({ stopped: true }), limit); return; }
      if (data.ok) end(data.result); else fail(data.error);
    };
    w.onerror = (e) => fail(e.message || 'The code cell could not start.');
    w.postMessage(msg);
  });
}

// Takes the network away from the worker before any code runs in it. The "model answer" is written by the AI and
// shared, and a request from here would carry the student's session.
const NETWORK = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts', 'Worker', 'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches', 'navigator'];
export function lockDown(scope) {
  for (let at = scope; at && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
    for (const name of NETWORK) {
      if (!Object.getOwnPropertyDescriptor(at, name)) continue;
      try { Object.defineProperty(at, name, { value: undefined, configurable: false, writable: false }); } catch { try { delete at[name]; } catch { /* fixed by the browser */ } }
    }
  }
}
