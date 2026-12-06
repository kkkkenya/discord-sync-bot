import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons.jsx';
import Sheet from '../Sheet.jsx';
import { docLabel, findReference, locate, splitBlocks, tutorText } from '../../../tutor/src/lib/document-refs.ts';

// The context sidebar on Crux web (2026-12-06), the same as Crux Harness's (learnharness components/session-context.tsx):
// the session's own files beside the lesson. When the tutor's latest message names one ("In your CAT 2, crank DC..."),
// it opens at the passage it means. A side column on a wide screen; on a phone a sheet the student opens from the
// "In your CAT 2" chip, so nothing covers the lesson unasked. Closed by the student, it stays closed for that session.

const KEY = (id) => `crux-sources:${id}`;
const readChoice = (id) => { try { return localStorage.getItem(KEY(id)); } catch { return null; } };
const writeChoice = (id, v) => { try { localStorage.setItem(KEY(id), v); } catch { /* private window */ } };
const wide = () => typeof matchMedia === 'function' && matchMedia('(min-width: 1024px)').matches;

// The tutor's latest reference in this turn: newest message first, back to the student's last message.
export function latestReference(messages, docs) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role === 'user') break;
    const text = tutorText(m);
    if (!text) continue;
    const ref = findReference(text, docs);
    if (ref) return { ref, key: `${m.id ?? i}:${ref.doc}:${JSON.stringify(ref.locator)}` };
  }
  return null;
}

export function useSources(id, sources, messages) {
  const docs = useMemo(() => (sources || []).map((s) => ({ name: s.name, title: s.title || '' })), [sources]);
  const [open, setOpenState] = useState(() => readChoice(id) === 'open' && wide());
  const [target, setTarget] = useState(null); // { doc, ref, tick }
  const handled = useRef('');
  const setOpen = (next) => { setOpenState(next); writeChoice(id, next ? 'open' : 'closed'); };
  useEffect(() => {
    if (!docs.length) return undefined;
    const t = setTimeout(() => {
      const found = latestReference(messages, docs);
      if (!found || found.key === handled.current) return;
      handled.current = found.key;
      setTarget((t0) => ({ doc: found.ref.doc, ref: found.ref, tick: (t0?.tick ?? 0) + 1 }));
      if (wide() && readChoice(id) !== 'closed') setOpenState(true);
    }, 500);
    return () => clearTimeout(t);
  }, [messages, docs, id]);
  const show = (doc) => { setTarget((t0) => ({ doc, ref: null, tick: (t0?.tick ?? 0) + 1 })); setOpen(true); };
  const showRef = () => setOpen(true);
  const label = target ? docLabel(docs[target.doc]?.name || '') || 'the file' : '';
  return { docs, open, setOpen, target, show, showRef, label };
}

const marked = (text, mark) => {
  if (!mark) return text;
  const at = text.toLowerCase().indexOf(mark);
  if (at < 0) return text;
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + mark.length)}</mark>{text.slice(at + mark.length)}</>;
};

function whereText(blocks, place) {
  const b = blocks[place.block];
  if (b.kind === 'heading') return `“${b.text.slice(0, 60)}”`;
  if (b.kind === 'page') return b.text;
  return `${b.page ? `p. ${b.page}, ` : ''}“${b.text.replace(/[#*$_`]/g, '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 8).join(' ')}…”`;
}

function Panel({ sessionId, docs, target, onShow, getText }) {
  const [texts, setTexts] = useState({});
  const current = target?.doc ?? 0;
  const box = useRef(null);
  useEffect(() => {
    if (!docs[current] || texts[current] !== undefined) return undefined;
    let gone = false;
    getText(current).then((t) => { if (!gone) setTexts((x) => ({ ...x, [current]: t })); })
      .catch((e) => { if (!gone) setTexts((x) => ({ ...x, [current]: { error: e.message || 'This file could not be opened.' } })); });
    return () => { gone = true; };
  }, [sessionId, current, docs, texts, getText]);
  const text = texts[current];
  const blocks = useMemo(() => (typeof text === 'string' ? splitBlocks(text) : []), [text]);
  const place = useMemo(() => (target?.ref && blocks.length ? locate(blocks, target.ref) : null), [target, blocks]);
  useEffect(() => {
    const el = place ? box.current?.querySelector(`[data-block="${place.block}"]`) : null;
    if (el) el.scrollIntoView({ block: 'center' }); else box.current?.scrollTo?.({ top: 0 });
  }, [place, target?.tick]);
  return (
    <>
      <ul className="srcs-list" aria-label="Files in this session">
        {docs.map((d, i) => (
          <li key={`${d.name}${i}`}>
            <button type="button" className="srcs-file" aria-current={i === current ? 'true' : undefined} onClick={() => onShow(i)} title={d.name}>
              <Icon name="file" /><span>{docLabel(d.name) || d.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="srcs-where row-sub" role="status">
        {target?.ref && target.doc === current ? (place ? `The tutor means ${whereText(blocks, place)}` : 'The tutor mentioned this file') : docs[current]?.name}
      </p>
      {text && typeof text === 'object' && <p className="sess-error" role="alert">{text.error}</p>}
      {text === undefined && <p className="row-sub srcs-where">Opening…</p>}
      {typeof text === 'string' && (
        <div className="srcs-text" ref={box}>
          {blocks.map((b, i) => {
            const on = place?.block === i;
            const cls = `srcs-block${on ? ' srcs-on' : ''}`;
            if (b.kind === 'page') return <p key={i} data-block={i} className={`${cls} srcs-page`}>{b.text}</p>;
            if (b.kind === 'heading') return <h3 key={i} data-block={i} className={cls}>{marked(b.text, on ? place.mark : '')}</h3>;
            return <p key={`${target?.tick ?? 0}:${i}`} data-block={i} className={cls}>{marked(b.text, on ? place.mark : '')}</p>;
          })}
        </div>
      )}
    </>
  );
}

// The panel: a column beside the lesson on a wide screen (portalled into the Study screen's row), a sheet on a phone.
export function SourcesPanel({ sessionId, src, getText }) {
  const [host, setHost] = useState(null);
  const [isWide, setWide] = useState(wide);
  useEffect(() => {
    setHost(document.querySelector('.st'));
    if (typeof matchMedia !== 'function') return undefined;
    const mq = matchMedia('(min-width: 1024px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  if (!src.open || !src.docs.length) return null;
  const panel = <Panel sessionId={sessionId} docs={src.docs} target={src.target} onShow={src.show} getText={getText} />;
  if (!isWide || !host) return <Sheet title="Your files" onClose={() => src.setOpen(false)} wide>{panel}</Sheet>;
  return createPortal(
    <aside className="srcs-side glass" aria-label="Your files">
      <header className="srcs-head">
        <b>Your files</b>
        <button type="button" className="navbtn" aria-label="Close your files" onClick={() => src.setOpen(false)}><Icon name="close" /></button>
      </header>
      {panel}
    </aside>,
    host,
  );
}
