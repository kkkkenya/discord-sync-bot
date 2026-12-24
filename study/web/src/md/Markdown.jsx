import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import { FigureCheck } from '../../../tutor/src/components/figure-check.tsx';
import { TrussCut } from '../../../tutor/src/components/truss-cut.tsx';
import FigureSliders from './FigureSliders.jsx';
import { renderMarkdown, showFbd, fbdCaption, cuttable, esc } from './render.js';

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

// Method of sections for the student (truss-cut.tsx, the Harness's own file). The solved figure would give the answer
// away, so the tool takes its place: at once for a practice truss, from a button under any other.
function addCut(fig) {
  const truss = fig.dataset.cut ? null : cuttable(fig.dataset.spec);
  if (!truss) return null;
  fig.dataset.cut = '1';
  const asked = 'asked' in fig.dataset;
  const box = document.createElement('div');
  box.className = 'md-cut';
  fig.after(box);
  const root = createRoot(box);
  const open = (solved = false) => {
    fig.hidden = true;
    root.render(<div><TrussCut key="cut" spec={truss} onSolved={() => asked && open(true)} closeLabel={asked ? 'See every force' : undefined}
      onClose={!asked || solved ? () => (asked ? reveal(fig) : close()) : undefined} /></div>);
  };
  const close = () => {
    fig.hidden = false;
    root.render(<button type="button" className="btn md-cut-open" onClick={() => open()}>Cut it yourself</button>);
  };
  if (asked) open(); else close();
  return () => queueMicrotask(() => root.unmount());
}

// Under any other practice figure: a box for each value it holds back, checked against the solver.
function addCheck(fig) {
  if (!('asked' in fig.dataset) || fig.dataset.cut) return null;
  fig.dataset.cut = '1';
  const box = document.createElement('div');
  box.className = 'md-cut';
  fig.after(box);
  fig.querySelector('figcaption').innerHTML = '';
  const root = createRoot(box);
  root.render(<div><FigureCheck spec={fig.dataset.spec} onReveal={() => reveal(fig)} /></div>);
  return () => queueMicrotask(() => root.unmount());
}

// the solved figure in place of a practice one
function reveal(fig) {
  const raw = JSON.parse(fig.dataset.spec);
  const spec = JSON.stringify({ ...raw, practice: false });
  const f = showFbd(spec);
  if (!f.ok) return;
  fig.dataset.spec = spec;
  delete fig.dataset.asked;
  fig.hidden = false;
  fig.nextElementSibling?.classList.contains('md-cut') && (fig.nextElementSibling.hidden = true);
  fig.querySelector('.md-fbd-fig').innerHTML = f.svg;
  fig.querySelector('figcaption').innerHTML = fbdCaption(f);
  addSliders(fig);
}

// sliders under a drawn figure (FigureSliders.jsx): at once, or when a practice figure shows its values
const sliderRoots = new WeakMap(); // figure -> its sliders' React root
function addSliders(fig) {
  if (fig.dataset.live || 'asked' in fig.dataset) return;
  const { spec } = fig.dataset;
  const first = showFbd(spec);
  if (!first.ok || !first.controls.length) return;
  fig.dataset.live = '1';
  const holder = fig.querySelector('.md-fbd-fig');
  const cap = fig.querySelector('figcaption');
  const box = document.createElement('div');
  box.className = 'md-fbd-controls';
  fig.insertBefore(box, cap);
  let reset = () => {};
  cap.addEventListener('click', (e) => { if (e.target.closest('.md-fbd-reset')) reset(); });
  const root = createRoot(box);
  sliderRoots.set(fig, root);
  root.render(<FigureSliders spec={spec} bindReset={(f) => { reset = f; }}
    onFigure={(f, moved) => { holder.innerHTML = f.svg; cap.innerHTML = fbdCaption(f, moved); }} />);
}
function removeSliders(fig) {
  const root = sliderRoots.get(fig);
  if (root) queueMicrotask(() => root.unmount()); // React does not allow it in the middle of its own render
}

function Markdown({ text, streaming = false, className = '' }) {
  const html = useMemo(() => renderMarkdown(text, { streaming }), [text, streaming]);
  const root = useRef(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return undefined;
    const figs = [...el.querySelectorAll('figure.md-fbd')];
    figs.forEach(addSliders);
    const undo = [...figs.map(addCut), ...figs.map(addCheck)].filter(Boolean);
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
    return () => { undo.forEach((f) => f()); figs.forEach(removeSliders); };
  }, [html]);
  const onClick = async (e) => {
    const show = e.target.closest('.md-fbd-reveal');
    if (show) { reveal(show.closest('figure')); return; }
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
