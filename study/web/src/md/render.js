// One renderer for tutor text (fixplan-j §3.9, D14). Plain JS that runs in Node (the test) and in the browser.
//   renderMarkdown(src, { streaming }) -> an HTML string. Nothing in the text can become markup: the Markdown
//   parser's raw-HTML tokens are escaped, links are limited to safe schemes and images are dropped.
//   - code blocks keep every space and newline (<pre class="md-code">, a Copy button beside it)
//   - ```mermaid  -> <div class="md-mermaid" data-src> (Markdown.jsx draws it; mermaid loads only then)
//   - ```fbd      -> <figure class="md-fbd" data-spec> with the SVG from tutor/src/lib/mechanics, or an error box
//   - $…$ and $$…$$ -> KaTeX
//   - a fence that is still streaming in shows as plain code until it closes
// Renderer choice: marked plus our own blocks (streamdown needs Tailwind-styled parts; see fixplan-j 3.9).
import katex from 'katex';
import { Marked } from 'marked';
import { hideSolved, questionSpec } from '../../../tutor/src/lib/mechanics/question-figure.ts';
import { analyze, applyControls, compareClaimed, liveControls, parseFbd, watched } from '../../../tutor/src/lib/mechanics/index.ts';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// The figure follows Crux's own colours, so it reads in light and dark.
const THEME = { fg: 'var(--text)', bg: 'var(--surface-solid)', accent: 'color-mix(in srgb, var(--a2) 62%, var(--text))', muted: 'var(--text-2)' };

const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

// What a figure shows for a spec and a set of slider values. Used here for the first draw and by Markdown.jsx for sliders.
export function showFbd(spec, values = {}, prefix = `fbd${hash(spec)}`) {
  const r = parseFbd(spec);
  if (!r.ok) return { ok: false, error: r.error };
  try {
    const controls = liveControls(r.parsed.spec, values);
    const moved = Object.keys(values).length > 0;
    const a = analyze({ spec: applyControls(r.parsed.spec, values), claimed: r.parsed.claimed }, THEME, prefix, !moved);
    const label = `Figure of a ${r.parsed.spec.kind}. ${[...a.solution.lines, a.solution.breaking].filter(Boolean).join('. ')}`;
    const svg = a.figure.svg.replace(/^<svg /, `<svg aria-label="${esc(label)}" `);
    return { ok: true, values: a.solution.values, di: a.solution.values.DI, svg, viewBox: a.figure.viewBox, controls, watch: watched(r.parsed.spec, a), lines: a.solution.lines, breaking: a.solution.breaking || '', warnings: a.solution.warnings, mismatches: a.mismatches, signOnly: a.mismatches.every((m) => compareClaimed({ [m.key]: -m.claimed }, a.solution).length === 0) };
  } catch (e) {
    return { ok: false, error: `${r.parsed.spec.kind}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

// The text under a figure: the "Crux check" line, solver warnings and any disagreement with the tutor's numbers.
export function fbdCaption(f, moved = false) {
  const check = `<p class="md-fbd-check"><b>Crux check:</b> ${esc([...f.lines, f.breaking].filter(Boolean).join(' · '))}${moved ? ' <button type="button" class="md-fbd-reset">Reset</button>' : ''}</p>`;
  const warn = f.warnings.map((w) => `<p class="md-fbd-note">${esc(w)}</p>`).join('');
  const miss = f.mismatches.length
    ? `<p class="md-fbd-miss" role="note">${f.signOnly ? 'Check the direction' : 'The text and the solver disagree'}: ${esc(f.mismatches.map((m) => `${m.key} is stated as ${m.claimed}, Crux gets ${Number(m.solved.toPrecision(4))}`).join('; '))}.</p>`
    : '';
  return check + warn + miss;
}

const codeBlock = (text, lang = '') =>
  `<div class="md-codewrap"><pre class="md-code"><code${lang ? ` class="language-${esc(lang.replace(/[^\w-]/g, ''))}"` : ''}>${esc(text)}</code></pre><button type="button" class="md-copy" aria-label="Copy code">Copy</button></div>`;

// The truss a student can cut (method of sections), or null: components/truss-cut.tsx does the rest.
export function cuttable(spec) {
  const r = parseFbd(spec);
  if (!r.ok || r.parsed.spec.kind !== 'truss' || r.parsed.spec.members.length < 4) return null;
  const f = showFbd(spec);
  return f.ok && f.di === 0 ? r.parsed.spec : null;
}
const drawing = (f) => `<div class="md-fbd-fig" style="aspect-ratio:${Math.round(f.viewBox.w)} / ${Math.round(f.viewBox.h)};max-width:${Math.round(f.viewBox.w)}px">${f.svg}</div>`;

// "practice": true, or a problem's own figure: only what the question gives is written on it until the student asks.
function askedFigure(spec) {
  const raw = JSON.parse(spec);
  const f = showFbd(JSON.stringify(questionSpec(raw)));
  if (!f.ok) return null;
  const svg = hideSolved(f.svg, raw, f.values).replace(/ aria-label="[^"]*"/, ` aria-label="Figure of a ${esc(raw.kind)}"`);
  return `<figure class="md-fbd" data-asked data-spec="${esc(spec)}">${drawing({ ...f, svg })}<figcaption><p>Work it out first. <button type="button" class="md-fbd-reveal">Show the values</button></p></figcaption></figure>`;
}

function fbdFigure(spec) {
  const f = showFbd(spec);
  if (!f.ok) {
    return `<div class="md-fbd-error" role="alert"><p><b>This figure could not be drawn.</b> ${esc(f.error)}</p>${codeBlock(spec)}</div>`;
  }
  if (JSON.parse(spec).practice === true) return askedFigure(spec);
  return `<figure class="md-fbd" data-spec="${esc(spec)}">${drawing(f)}<figcaption>${fbdCaption(f)}</figcaption></figure>`;
}

// ---- maths: lifted out before Markdown sees the text, put back after ----
const MATH = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<![\\$\w])\$(?=\S)[^$\n]*?\S\$(?![\w$]))/g;
const typeset = (tex, display) => {
  try { return katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'html' }); } catch { return esc(tex); }
};
const MARK = (n) => `${n}`;

// Markdown with raw HTML turned into text and only safe links
const CALLOUT = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*\n|[ \t]*$)/i;
// A picture's address can carry the student's data out, and drawing loads it at once (same rule in the Harness, md-blocks.tsx).
const MERMAID_LOADS = /<\s*(img|image)\b|\bimg["']?\s*:|!\[[^\]]*\]\(|url\s*\(|@import|themeCSS/i;
const md = new Marked({ gfm: true, breaks: false });
md.use({
  renderer: {
    html: ({ text }) => esc(text),
    image: ({ text }) => esc(text || ''),
    link({ href, title, tokens }) {
      const inner = this.parser.parseInline(tokens);
      return /^(https?:|mailto:|#)/i.test(href || '')
        ? `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ''} target="_blank" rel="noopener noreferrer">${inner}</a>`
        : inner;
    },
    blockquote({ text }) {
      const m = CALLOUT.exec(text || '');
      if (!m) return false;
      const kind = m[1].toLowerCase();
      const title = `${kind[0].toUpperCase()}${kind.slice(1)}`;
      const rest = text.slice(m[0].length);
      const body = rest.trim() ? md.parse(rest) : '';
      return `<div class="md-callout md-callout-${kind}" role="note"><p class="md-callout-title">${title}</p>${body}</div>\n`;
    },
    code: ({ text, lang, raw }) => {
      const l = (lang || '').trim().split(/\s+/)[0].toLowerCase();
      const closed = /(^|\n)[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.test(raw.replace(/\n+$/, '')) && raw.trim().split('\n').length > 1;
      const live = md.streaming && !closed; // still being written: plain code
      if (!live && l === 'mermaid' && MERMAID_LOADS.test(text)) return `<p class="md-note">Diagram not drawn: it would load a picture from outside Crux. Here is its text.</p>${codeBlock(text)}`;
      if (!live && l === 'mermaid') return `<div class="md-mermaid" data-src="${esc(text)}">${codeBlock(text)}</div>`;
      if (!live && l === 'fbd') return fbdFigure(text);
      return codeBlock(text, l);
    },
  },
});

export function renderMarkdown(src, { streaming = false } = {}) {
  const maths = [];
  const sources = []; // the TeX as written, for a marker that lands inside a tag (a link's href, a data attribute)
  const text = String(src ?? '').replace(/\r\n?/g, '\n');
  // keep maths out of code: split the text on fences and inline code first
  const parts = text.split(/(^[ ]{0,3}(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ ]{0,3}(?:`{3,}|~{3,})[ \t]*(?=\n|$)|$)|`[^`\n]+`)/m);
  const lifted = parts.map((p, i) => (i % 2 ? p : p.replace(MATH, (m) => {
    const display = m.startsWith('$$') || m.startsWith('\\[');
    const tex = m.startsWith('$$') ? m.slice(2, -2) : m.startsWith('\\[') || m.startsWith('\\(') ? m.slice(2, -2) : m.slice(1, -1);
    maths.push(typeset(tex.trim(), display));
    sources.push(m);
    return MARK(maths.length - 1);
  }))).join('');
  md.streaming = streaming;
  let html = md.parse(lifted);
  // outside tags a marker becomes the typeset maths; inside a tag only the escaped source, so quotes and markup from
  // KaTeX can never land in an attribute
  const mark = new RegExp(MARK(String.raw`(\d+)`), 'g');
  html = html.replace(/<[^>]*>|[^<]+/g, (chunk) => chunk.replace(mark, (_, n) => (chunk.startsWith('<') ? esc(sources[Number(n)] ?? '') : maths[Number(n)] ?? '')));
  return html;
}
