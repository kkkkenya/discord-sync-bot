import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as pdfjs from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api, editQueued } from './api.js';
import { tracker } from './temp-ids.js';
import { Icon } from './icons.jsx';
import { useDialog } from './dialog.js';
import { retry } from './retry.js';
import { PdfPage, TextPage } from '../../tutor/src/lib/pdf-view/page.tsx';
import { nextZoom } from '../../tutor/src/lib/pdf-view/size.ts';
import { usePanel } from '../../tutor/src/lib/pdf-view/use-panel.ts';
import { spanNear, useZoom, zoomName } from '../../tutor/src/lib/pdf-view/use-zoom.ts';

// Hub PDFs inside Crux, read-only, each in a tab, opened at a page. It never downloads a whole file: pdf.js asks for
// the byte ranges it needs through /api/files/bytes (Discord's links can't be read by the app directly), and pages
// are drawn as you reach them. Text can be selected: "Pin to notes" (the notes bar) and "Highlight" (saved in your
// account as data.marks, drawn back on the page). Collapsed, the tabs wait in a dock. Loaded only when a file is opened.
// It shares the screen: a panel beside the page on laptops, a sheet over the lower half on phones, sized by a handle that
// stops at small, half and full. Sizes, zoom, drawing and Read as text are the laptop app's own files (lib/pdf-view).
pdfjs.GlobalWorkerOptions.workerSrc = worker;
const CHUNK = 256 * 1024;
const waiting = tracker(); // highlights removed while still being saved

async function part(url, from, to) {
  const r = await fetch(`/api/files/bytes?url=${encodeURIComponent(url)}&from=${from}&to=${to}`, { credentials: 'same-origin' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Couldn't load the file (${r.status}).`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), total: Number(r.headers.get('content-range')?.split('/')[1]) };
}
const isPdf = (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF

// One loaded document per open file, shared by the full viewer and the mini reader in the notes bar, so switching
// between them never fetches it again. → { doc, ratio (page 1's height / width) } or { notPdf: true }
const docs = new Map();
export function loadDoc(url) {
  if (!docs.has(url)) {
    docs.set(url, (async () => {
      const first = await part(url, 0, CHUNK - 1);
      if (!isPdf(first.bytes)) return { notPdf: true };
      const transport = new pdfjs.PDFDataRangeTransport(first.total || first.bytes.length, first.bytes);
      // pdf.js never asks for a range twice, so a lost one is retried here; if it stays lost the document is dropped
      transport.requestDataRange = (begin, end) => retry(() => part(url, begin, end - 1))
        .then(({ bytes }) => transport.onDataRange(begin, bytes))
        .catch((e) => { dropDoc(url); window.dispatchEvent(new CustomEvent('crux-pdf-failed', { detail: { url, message: e.message } })); });
      const doc = await pdfjs.getDocument({ range: transport, rangeChunkSize: CHUNK, disableAutoFetch: true, disableStream: true }).promise;
      const p1 = (await doc.getPage(1)).getViewport({ scale: 1 });
      return { doc, ratio: p1.height / p1.width };
    })().catch((e) => { docs.delete(url); throw e; }));
  }
  return docs.get(url);
}
const dropDoc = (url) => { const d = docs.get(url); docs.delete(url); d?.then((r) => r.doc?.destroy()).catch(() => {}); };
// each page's text once, for Find (pages are only fetched as the search reaches them)
const texts = new WeakMap();
async function pageText(doc, n) {
  if (!texts.has(doc)) texts.set(doc, new Map());
  const m = texts.get(doc);
  if (!m.has(n)) m.set(n, (await (await doc.getPage(n)).getTextContent()).items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').toLowerCase());
  return m.get(n);
}
const short = (name) => String(name || 'File').replace(/\.[a-z0-9]+$/i, '').replace(/\(?z-?library\)?/gi, '').replace(/_/g, ' ').trim();

const textLayer = (o) => new pdfjs.TextLayer(o);

function Reader({ tab, onPage, marks, setMarks, onProblem }) {
  const [doc, setDoc] = useState(null);
  const [ratio, setRatio] = useState(1.414);
  const [span, setSpan] = useState(null);
  const [problem, setProblem] = useState('');
  const [notPdf, setNotPdf] = useState(false);
  const [at, setAt] = useState(tab.page || 1);
  const [asText, setAsText] = useState(false);
  const [open, setOpen] = useState(null); // the highlight tapped: { m, x, y }
  const { scroller, zoom, zoomTo, drawn, textWidth, keep, go, scrolled, narrow, roomy } = useZoom({ p: '', doc, ratio, span, asText, start: tab.page || 1 });
  const [goTo, setGoTo] = useState('');
  const [find, setFind] = useState('');
  const [finding, setFinding] = useState(false); // on a narrow panel the find box takes the row
  const [found, setFound] = useState(null); // { q, page } | { q, none: true } | { q, looking: page }
  const findBox = useRef(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const failed = (e) => { if (e.detail.url !== tab.url) return; setDoc(null); setProblem("Couldn't load the rest of this file. Check your connection."); };
    window.addEventListener('crux-pdf-failed', failed);
    return () => window.removeEventListener('crux-pdf-failed', failed);
  }, [tab.url]);
  const again = () => { dropDoc(tab.url); setProblem(''); setAttempt((n) => n + 1); };
  useEffect(() => {
    let gone = false;
    loadDoc(tab.url).then(async (r) => {
      if (gone) return;
      if (r.notPdf) { setNotPdf(true); return; }
      const from = Math.min(tab.page || 1, r.doc.numPages);
      const words = await spanNear(r.doc, from);
      if (gone) return;
      go(from, true);
      setSpan(words); setRatio(r.ratio); setDoc(r.doc);
    }).catch((e) => { if (!gone) setProblem(e.message); });
    return () => { gone = true; };
  }, [tab.url, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onPage(at); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ctrl+F finds in the file, not the page behind it
  useEffect(() => {
    const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); setFinding(true); requestAnimationFrame(() => { findBox.current?.focus(); findBox.current?.select(); }); } };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  // the next page after the one shown (or after the last match) with the words on it, round to the start once
  const search = async (e) => {
    e.preventDefault();
    const q = find.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!q || !doc) return;
    const from = found?.q === q && found.page ? found.page : at - 1;
    for (let i = 1; i <= doc.numPages; i++) {
      const n = ((from + i - 1) % doc.numPages) + 1;
      if (i % 10 === 1) setFound({ q, looking: n });
      try { if ((await pageText(doc, n)).includes(q)) { setFound({ q, page: n }); go(n); return; } } catch { /* a page that won't load is skipped */ }
    }
    setFound({ q, none: true });
  };

  // "Highlight" from the selection toolbar (StickyBar's PinButton): the selected lines, as fractions of the page
  useEffect(() => {
    const mark = async (e) => {
      const range = e.detail.range;
      const pageEl = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)?.closest('.pdf-page:not(.is-text)');
      if (!pageEl || !scroller.current?.contains(pageEl)) return;
      const box = pageEl.getBoundingClientRect();
      const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1 && r.bottom > box.top && r.top < box.bottom)
        .map((r) => [(r.left - box.left) / box.width, (r.top - box.top) / box.height, r.width / box.width, r.height / box.height]);
      if (!rects.length) return;
      const draft = { id: `new-${Date.now()}`, file: tab.fileId, page: Number(pageEl.dataset.page), rects, text: range.toString().trim().slice(0, 1000) };
      setMarks((ms) => [...ms, draft]);
      try {
        const made = await api('POST', 'marks', draft);
        const meanwhile = waiting.take(draft.id);
        if (made.queued) { if (meanwhile) editQueued('marks', draft.id, null); }
        else if (meanwhile) await api('DELETE', `marks/${made.id}`);
        else setMarks((ms) => ms.map((x) => (x.id === draft.id ? made : x)));
      } catch (err) { onProblem(err.message); }
    };
    window.addEventListener('crux-highlight', mark);
    return () => window.removeEventListener('crux-highlight', mark);
  }, [tab.fileId, setMarks, onProblem]);
  const removeMark = (m) => {
    setMarks((ms) => ms.filter((x) => x.id !== m.id));
    setOpen(null);
    if (!m.id.startsWith('new-')) api('DELETE', `marks/${m.id}`).catch((e) => onProblem(e.message));
    else if (!editQueued('marks', m.id, null)) waiting.remove(m.id);
  };
  const pinMark = (m) => {
    window.dispatchEvent(new CustomEvent('crux-pin', { detail: { text: m.text, from: `${short(tab.name)} · p. ${m.page}` } }));
    setOpen(null);
  };

  const mine = marks.filter((m) => m.file === tab.fileId);
  const hit = found?.page ? found.q : '';
  const numbers = doc ? Array.from({ length: doc.numPages }, (_, i) => i + 1) : [];
  const finder = (
    <form className="pdf-find" role="search" onSubmit={search}>
      <Icon name="search" />
      <input ref={findBox} value={find} onChange={(e) => { setFind(e.target.value); setFound(null); }} placeholder="Find in file" aria-label="Find in this file" autoFocus={narrow}
        onKeyDown={(e) => { if (narrow && e.key === 'Escape') { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setFinding(false); } }} />
      {found && <span className="small muted pdf-found" role="status">{found.looking ? `p. ${found.looking}…` : found.none ? 'Not found' : `p. ${found.page} · Enter for next`}</span>}
    </form>
  );
  return (
    <>
      {doc && (narrow && finding ? (
        <div className="pdf-tools">{finder}<button type="button" className="iconbtn" aria-label="Close search" onClick={() => { setFinding(false); setFound(null); }}><Icon name="close" /></button></div>
      ) : (
        <div className={`pdf-tools${roomy ? ' is-roomy' : ''}`}>
          {!narrow && <button type="button" className="iconbtn pdf-up" aria-label="Previous page" disabled={at <= 1} onClick={() => go(at - 1)}><Icon name="down" /></button>}
          <form className="pdf-goto" onSubmit={(e) => { e.preventDefault(); const n = Math.round(Number(goTo)); if (n >= 1 && n <= doc.numPages) go(n); setGoTo(''); }}>
            <input className="num" inputMode="numeric" value={goTo} onChange={(e) => setGoTo(e.target.value.replace(/\D/g, ''))} placeholder={String(at)} aria-label={`Go to page (1 to ${doc.numPages})`} title="Type a page and press Enter" />
            <span className="num">/ {doc.numPages}</span>
          </form>
          {!narrow && <button type="button" className="iconbtn" aria-label="Next page" disabled={at >= doc.numPages} onClick={() => go(at + 1)}><Icon name="down" /></button>}
          <span className="pdf-zoom" role="group" aria-label="Zoom">
            <button type="button" className="btn plain" aria-label="Smaller" disabled={asText || zoom === 'page'} onClick={() => zoomTo(nextZoom(zoom, -1))}>−</button>
            <button type="button" className="btn plain num" aria-label={`${zoomName(zoom)}: back to text width`} title="Back to text width" disabled={asText} onClick={() => zoomTo('text')}>{zoomName(zoom)}</button>
            <button type="button" className="btn plain" aria-label="Larger" disabled={asText || zoom >= 2} onClick={() => zoomTo(nextZoom(zoom, 1))}>+</button>
          </span>
          <button type="button" className="btn plain pdf-astext" aria-pressed={asText} aria-label="Read as text" title="Read as text" onClick={() => setAsText((x) => !x)}><b aria-hidden="true">Aa</b>{!narrow && <span>Read as text</span>}</button>
          {narrow ? <button type="button" className="iconbtn" aria-label="Find in this file" onClick={() => setFinding(true)}><Icon name="search" /></button> : finder}
        </div>
      ))}
      <div className={`pdf-scroll${asText ? ' is-text' : ''}`} ref={scroller} onScroll={() => { setOpen(null); scrolled(); }} tabIndex={0} role="region" aria-label="Pages">
        {problem && <p className="notice bad" role="alert">{problem} <button type="button" className="btn plain" onClick={again}>Try again</button></p>}
        {notPdf && <p className="notice">This file isn't a PDF, so Crux can't show it here. Open it in Discord instead.</p>}
        {!doc && !problem && !notPdf && <div className="pdf-loading"><div className="skeleton" /><p className="small">Opening{tab.page ? ` at page ${tab.page}` : ''}…</p></div>}
        {asText && doc && <p className="pdf-textnote small">Formulas and side-by-side columns can come out jumbled here. Check them on the page.</p>}
        {numbers.map((n) => (asText
          ? <TextPage key={`t${n}`} p="" doc={doc} n={n} width={textWidth} onSeen={setAt} onShape={keep} hit={hit} button="btn plain" onPage={(to) => { go(to, true); setAsText(false); }} />
          : (
            <PdfPage key={n} p="" doc={doc} n={n} width={drawn} ratio={ratio} onSeen={setAt} onShape={keep} hit={hit} layer={textLayer}>
              {mine.filter((m) => m.page === n).map((m) => m.rects.map((x, i) => (
                <button key={`${m.id}-${i}`} type="button" className="pdf-mark" aria-label={`Highlight: ${m.text}`} title={m.text}
                  style={{ left: `${x[0] * 100}%`, top: `${x[1] * 100}%`, width: `${x[2] * 100}%`, height: `${x[3] * 100}%` }}
                  onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setOpen({ m, x: b.left + b.width / 2, y: b.bottom + 6 }); }} />
              )))}
            </PdfPage>
          )
        ))}
      </div>
      {open && createPortal(
        <div className="pdf-markmenu glass" style={{ left: Math.min(Math.max(open.x, 110), window.innerWidth - 110), top: Math.min(open.y, window.innerHeight - 60) }}>
          <button type="button" className="btn plain" onClick={() => pinMark(open.m)}><Icon name="pin" /> Pin to notes</button>
          <button type="button" className="btn plain" onClick={() => removeMark(open.m)}><Icon name="trash" /> Remove</button>
        </div>, scroller.current.closest('.pdfview'))}
    </>
  );
}

// The collapsed viewer in the notes bar: the page you were on, live and small, with page arrows, a chip per open
// file, and Continue reading. Same loaded document as the full viewer (loadDoc), so nothing is fetched twice.
function Mini({ tabs, tab, marks, onActivate, onCloseTab, onPage }) {
  const canvas = useRef(null);
  const box = useRef(null);
  const [info, setInfo] = useState(null); // { pages }
  const [problem, setProblem] = useState('');
  const [turn, setTurn] = useState(''); // 'next' | 'prev': which way the page slides in
  const page = tab.page || 1;
  useEffect(() => {
    let gone = false;
    let task;
    setProblem('');
    loadDoc(tab.url).then(async (r) => {
      if (gone) return;
      if (r.notPdf) { setProblem("Not a PDF: open it in Discord."); return; }
      setInfo({ pages: r.doc.numPages });
      const p = await r.doc.getPage(Math.min(page, r.doc.numPages));
      if (gone) return;
      const width = box.current?.clientWidth || 260;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = p.getViewport({ scale: (width / p.getViewport({ scale: 1 }).width) * dpr });
      const c = canvas.current;
      c.width = vp.width; c.height = vp.height;
      task = p.render({ canvasContext: c.getContext('2d'), viewport: vp });
      await task.promise.catch(() => {});
    }).catch((e) => { if (!gone) setProblem(e.message); });
    return () => { gone = true; task?.cancel(); };
  }, [tab.url, page]);
  const go = (n) => { if (!info || n < 1 || n > info.pages) return; setTurn(n > page ? 'next' : 'prev'); onPage(tab.fileId, n); };
  const lit = marks.filter((m) => m.file === tab.fileId && m.page === page).length;
  return (
    <section className="mini-reader" aria-label={`Reading ${short(tab.name)}`}>
      <div className="mini-head">
        <span className="mini-live" aria-hidden="true" />
        <span className="mini-name" title={short(tab.name)}>{short(tab.name)}</span>
        <button type="button" className="iconbtn" aria-label={`Close ${short(tab.name)}`} onClick={() => onCloseTab(tab.fileId)}><Icon name="close" /></button>
      </div>
      <button type="button" ref={box} className={`mini-page ${turn}`} key={`${tab.fileId}:${page}`} onClick={() => onActivate(tab.fileId)} aria-label={`Continue reading at page ${page}`}>
        <canvas ref={canvas} />
        {problem && <span className="mini-problem">{problem}</span>}
        <span className="mini-go"><Icon name="file" /> Continue reading</span>
        {lit > 0 && <span className="mini-lit">{lit} highlight{lit === 1 ? '' : 's'}</span>}
      </button>
      <div className="mini-foot">
        <button type="button" className="iconbtn" aria-label="Previous page" disabled={page <= 1} onClick={() => go(page - 1)}><Icon name="chevron" /></button>
        <span className="num mini-at">p. {page}{info ? ` / ${info.pages}` : ''}</span>
        <button type="button" className="iconbtn" aria-label="Next page" disabled={!info || page >= info.pages} onClick={() => go(page + 1)}><Icon name="chevron" /></button>
      </div>
      {tabs.length > 1 && (
        <div className="mini-tabs">
          {tabs.filter((t) => t.fileId !== tab.fileId).map((t) => (
            <button key={t.fileId} type="button" className="chip" onClick={() => onActivate(t.fileId, true)} title={short(t.name)}>{short(t.name)} · p. {t.page || 1}</button>
          ))}
        </div>
      )}
    </section>
  );
}

const RAIL = 92; // px the menu takes on laptops
// where the minimised file lives: the small reader in the notes column, or its tab in the dock
function homeBox() {
  const notes = window.innerWidth >= 1100 && document.querySelector('.notesbar:not(.is-folded) .notes-body')?.getBoundingClientRect();
  if (notes?.width) return { left: notes.left, top: notes.top, width: notes.width, height: 200 };
  const dock = document.querySelector('.pdf-dock .pdf-tab')?.getBoundingClientRect();
  return dock?.width ? dock : null;
}
// tabs [{ fileId, url, name, page }], active (fileId), expanded. A collapsed viewer is just the dock of tabs.
export default function PdfViewer({ tabs, active, expanded, jump, marks: saved, onActivate, onCloseTab, onCollapse, onPage, onProblem }) {
  const [marks, setMarks] = useState(saved);
  useEffect(() => { setMarks(saved); }, [saved]);
  const view = useRef(null);
  const { layout, stop, modal, leaving, minimise, moveTo, fromHome, handle } = usePanel({ view, expanded, jump, rail: RAIL, home: homeBox, onCollapse });
  useDialog(view, minimise, { on: modal, focus: '.pdf-bar button' }); // beside the page it isn't a dialog: the page stays in use

  // the notes bar's slot for the mini reader exists once the page has drawn: look again after each change
  const [, setDrawn] = useState(0);
  useEffect(() => { setDrawn((n) => n + 1); }, [expanded, tabs.length]);
  const close = (id) => { const t = tabs.find((x) => x.fileId === id); if (t) dropDoc(t.url); onCloseTab(id); };
  const tab = tabs.find((t) => t.fileId === active) || tabs[0];
  if (!tab) return null;
  const bringBack = (id, keepSmall) => { if (!keepSmall) fromHome(); onActivate(id, keepSmall); };
  const strips = (open) => (
    <div className="pdf-tabs" role="group" aria-label="Open files">
      {tabs.map((t) => (
        <span key={t.fileId} className="pdf-tab">
          <button type="button" aria-pressed={open ? t.fileId === tab.fileId : undefined} onClick={() => (open ? onActivate(t.fileId) : bringBack(t.fileId))} title={short(t.name)}>
            <Icon name="file" /><span className="pdf-tab-name">{short(t.name)}</span><span className="num muted">p. {t.page || 1}</span>
          </button>
          <button type="button" className="pdf-tab-x" aria-label={`Close ${short(t.name)}`} onClick={() => close(t.fileId)}><Icon name="close" /></button>
        </span>
      ))}
    </div>
  );
  const slot = !expanded && typeof document !== 'undefined' ? document.getElementById('notes-reading') : null;
  const asStrip = layout === 'sheet' && stop === 'small';
  return (
    <>
      {(!expanded || leaving) && <nav key="dock" className="pdf-dock glass" aria-label="Open files">{strips(false)}</nav>}
      {slot && createPortal(<Mini tabs={tabs} tab={tab} marks={marks} onActivate={bringBack} onCloseTab={close} onPage={onPage} />, slot)}
      {expanded && (
        <div key="view" ref={view} className={`pdfview is-${layout} at-${stop}`} role={modal ? 'dialog' : 'complementary'} aria-modal={modal || undefined} aria-label={short(tab.name)} data-file-id={tab.fileId}
          inert={leaving || undefined} onKeyDown={(e) => { if (!modal && e.key === 'Escape') { e.stopPropagation(); minimise(); } }}>
          {handle && <div className="pdf-handle" {...handle} />}
          {asStrip ? (
            <header className="pdf-bar pdf-strip" key="strip">
              <button type="button" className="pdf-reopen" title="Open" onClick={() => moveTo('half')}><Icon name="file" /><span className="pdf-tab-name">{short(tab.name)}</span><span className="num muted">p. {tab.page || 1}</span></button>
              <button type="button" className="iconbtn" aria-label={`Close ${short(tab.name)}`} onClick={() => close(tab.fileId)}><Icon name="close" /></button>
            </header>
          ) : (
            <header className="pdf-bar glass" key="bar">
              <button type="button" className="iconbtn" aria-label="Collapse the viewer" title="Collapse (Esc)" onClick={minimise}><Icon name="down" /></button>
              {strips(true)}
            </header>
          )}
          <div className="pdf-reader" key="reader" inert={asStrip || undefined}>
            <Reader key={`${tab.fileId}:${jump}`} tab={tab} onPage={(p) => onPage(tab.fileId, p)} marks={marks} setMarks={setMarks} onProblem={onProblem} />
          </div>
        </div>
      )}
    </>
  );
}
