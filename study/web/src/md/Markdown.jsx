import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import 'katex/dist/katex.min.css';
import { renderMarkdown, showFbd, fbdCaption, esc } from './render.js';

// Renders tutor text from renderMarkdown, then finishes the parts a string cannot do: Mermaid drawn to SVG (mermaid is
// imported only when a message has one), Copy buttons on code, and sliders under the figures. Text stays selectable.
let mermaidLib = null;
const drawn = new Map(); // source -> svg, so a streaming message does not redraw a finished diagram
let mermaidN = 0;
const drawMermaid = async (src) => {
  if (drawn.has(src)) return drawn.get(src);
  mermaidLib = mermaidLib || import('mermaid').then((m) => {
    const dark = document.documentElement.dataset.theme === 'dark'
      || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    m.default.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'neutral', fontFamily: 'inherit' });
    return m.default;
  });
  const m = await mermaidLib;
  const { svg } = await m.render(`mmd${++mermaidN}`, src);
  drawn.set(src, svg);
  return svg;
};

const copyText = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
};
export { copyText };

const fmt = (n, step) => n.toFixed(Math.max(0, Math.min(4, Math.ceil(-Math.log10(step || 1)))));

// Play / Pause for a playable control (a crank angle): one sweep of its range takes SWEEP_MS, about 24 frames a second,
// wrapping at the end. Stops when paused or when the figure leaves the page.
const SWEEP_MS = 4000;
function playButton(c, get, set, fig) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'md-fbd-play';
  let raf = 0;
  const show = (on) => {
    btn.textContent = on ? 'Pause' : 'Play';
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${c.label}`);
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; show(false); };
  btn.addEventListener('click', () => {
    if (raf) { stop(); return; }
    let last = performance.now();
    const tick = (now) => {
      if (!fig.isConnected) { stop(); return; }
      if (now - last >= 40) {
        const raw = get() + ((c.max - c.min) * (now - last)) / SWEEP_MS;
        set(Math.round((raw > c.max ? c.min + (raw - c.max) : raw) / c.step) * c.step);
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    show(true);
  });
  show(false);
  return btn;
}

// sliders under a drawn figure: moving one re-solves and redraws in the browser, no model call
function addSliders(fig) {
  if (fig.dataset.live) return;
  const spec = fig.dataset.spec;
  const first = showFbd(spec);
  if (!first.ok || !first.controls.length) return;
  fig.dataset.live = '1';
  const holder = fig.querySelector('.md-fbd-fig');
  const cap = fig.querySelector('figcaption');
  const box = document.createElement('div');
  box.className = 'md-fbd-controls';
  const values = {};
  const redraw = () => {
    const f = showFbd(spec, values, `fbdlive${Math.random().toString(36).slice(2, 7)}`);
    if (!f.ok) { cap.insertAdjacentHTML('afterbegin', `<p class="md-fbd-note" role="alert">${esc("This setting can't be solved. Showing the last figure that could.")}</p>`); return; }
    cap.querySelectorAll('[role="alert"]').forEach((n) => n.remove());
    holder.innerHTML = f.svg;
    cap.innerHTML = fbdCaption(f, Object.keys(values).length > 0);
  };
  first.controls.forEach((c) => {
    const row = document.createElement('label');
    row.className = 'md-fbd-row';
    row.innerHTML = `<span class="md-fbd-label">${esc(c.label)}</span><input type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${c.value}" aria-label="${esc(c.label)}"><output>${c.multiplier ? '×' : ''}${fmt(c.value, c.step)}${c.multiplier ? '' : esc(` ${c.unit}`.trimEnd())}</output>`;
    const input = row.querySelector('input');
    const out = row.querySelector('output');
    const set = (v) => {
      values[c.key] = v;
      input.value = v;
      out.textContent = `${c.multiplier ? '×' : ''}${fmt(v, c.step)}${c.multiplier ? '' : ` ${c.unit}`.trimEnd()}`;
      redraw();
    };
    input.addEventListener('input', () => set(Number(input.value)));
    box.appendChild(row);
    if (c.play) box.appendChild(playButton(c, () => values[c.key] ?? c.value, set, fig));
  });
  cap.addEventListener('click', (e) => {
    if (!e.target.closest('.md-fbd-reset')) return;
    Object.keys(values).forEach((k) => delete values[k]);
    box.querySelectorAll('.md-fbd-row').forEach((row, i) => {
      const c = first.controls[i];
      row.querySelector('input').value = c.value;
      row.querySelector('output').textContent = `${c.multiplier ? '×' : ''}${fmt(c.value, c.step)}${c.multiplier ? '' : ` ${c.unit}`.trimEnd()}`;
    });
    redraw();
  });
  fig.insertBefore(box, cap);
}

function Markdown({ text, streaming = false, className = '' }) {
  const html = useMemo(() => renderMarkdown(text, { streaming }), [text, streaming]);
  const root = useRef(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    el.querySelectorAll('figure.md-fbd').forEach(addSliders);
    el.querySelectorAll('.md-mermaid').forEach((box) => {
      const src = box.dataset.src;
      const put = (svg) => { box.innerHTML = svg; box.classList.add('drawn'); };
      if (drawn.has(src)) { put(drawn.get(src)); return; }
      drawMermaid(src).then((svg) => { if (box.isConnected) put(svg); }).catch(() => {
        // it would not parse: leave the source and say so
        if (box.querySelector('.md-note')) return;
        box.insertAdjacentHTML('beforeend', '<p class="md-note">This diagram could not be drawn. Here is its text.</p>');
      });
    });
  }, [html]);
  const onClick = async (e) => {
    const b = e.target.closest('.md-copy');
    if (!b) return;
    const code = b.parentElement.querySelector('code');
    if (!code) return;
    const ok = await copyText(code.textContent.replace(/\n$/, ''));
    b.textContent = ok ? 'Copied' : 'Could not copy';
    setTimeout(() => { b.textContent = 'Copy'; }, 1600);
  };
  // eslint-disable-next-line react/no-danger
  return <div ref={root} className={`md ${className}`.trim()} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default memo(Markdown);
