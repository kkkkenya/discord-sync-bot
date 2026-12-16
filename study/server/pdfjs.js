// pdf.js on Node loads ./pdf.worker.mjs via a dynamic import that Vercel's file tracer can't follow,
// leaving the worker out of the function bundle so getDocument throws "Setting up fake worker failed".
// A static import bundles the worker and registering it on globalThis skips the runtime file lookup.
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

globalThis.pdfjsWorker ||= worker;

export { getDocument };
