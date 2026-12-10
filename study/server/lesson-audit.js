// Lesson audit (owner, 2026-12-10: "a system that will work for all units, even the 5th year ones"). Pure: it reads
// a recorded lesson from any unit and lists what a student would see broken, and whether the lesson went step by
// step. Nothing here is unit-specific, so it covers every unit the hub has. tools/lesson-audit.js runs it on files.
//
//   auditText(markdown) -> [{ kind, detail }]
//   auditLesson(messages) -> { findings: [{ kind, detail, where }], shape: { questions, plan, probedFirst, figures } }
//
// kinds: math-error (KaTeX cannot parse it), math-fence (a multi-line $$ block opened on its first row: Harness
// before 0.10.5 drops that row), long-math (a display line too long for a phone), text-art (a diagram drawn in
// characters instead of an fbd figure), figure-error, figure-mismatch (the text and Crux's solver disagree),
// json-debris (tool JSON left in what the student reads).
import katex from 'katex';
import { showFbd } from '../web/src/md/render.js';
import { repairLatex } from '../tutor/src/src/core/math-delims.ts';

const FENCE = /^[ ]{0,3}(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n[ ]{0,3}\1[ \t]*$/gm;
const MATH = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<![\\$\w])\$(?=\S)[^$\n]*?\S\$(?![\w$]))/g;
// characters that only turn up when a figure is drawn with text
const ART = /[↑↓←→▲▼►◄─│┼┌┐└┘├┤═║↺↻]|\|\s*$|-{4,}|={4,}/m;
export const LONG_MATH = 28; // visible characters on one display line: the 2026-12-10 phone check clipped a 33-character line at 375 px

// roughly how many characters a TeX line shows once typeset: a fraction is as wide as its longer part,
// \text{..} is its letters, a command is one symbol, braces and scripts take no room
export function mathWidth(tex) {
  let t = tex;
  for (let i = 0; i < 4; i++) t = t.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => (a.length >= b.length ? a : b));
  return t.replace(/\\(text|mathrm|operatorname|mathbf)\{([^{}]*)\}/g, '$2').replace(/\\[A-Za-z]+/g, '#').replace(/\\./g, '').replace(/[{}^_\s]/g, '').length;
}

const short = (s, n = 70) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function auditText(src) {
  const text = String(src ?? '').replace(/\r\n?/g, '\n');
  const out = [];
  const add = (kind, detail) => out.push({ kind, detail });
  // fenced blocks: figures and text art; the rest of the text is checked with the fences taken out
  const prose = text.replace(FENCE, (_, _f, info, body) => {
    const lang = info.trim().split(/\s+/)[0].toLowerCase();
    if (lang === 'fbd') {
      const f = showFbd(body);
      if (!f.ok) add('figure-error', short(f.error));
      else if (f.mismatches?.length) add('figure-mismatch', f.mismatches.map((m) => `${m.key}: text ${m.claimed}, Crux ${Number(m.solved.toPrecision(4))}`).join('; '));
    } else if ((!lang || lang === 'text' || lang === 'txt') && body.split('\n').length >= 3 && ART.test(body)) {
      add('text-art', short(body.split('\n').find((l) => ART.test(l)).trim()));
    }
    return '\n';
  });
  for (const m of prose.match(MATH) || []) {
    const display = m.startsWith('$$') || m.startsWith('\\[');
    const tex = m.startsWith('$') && !m.startsWith('$$') ? m.slice(1, -1) : m.slice(2, -2);
    try {
      katex.renderToString(tex, { displayMode: display, throwOnError: true, strict: 'ignore' });
    } catch (e) {
      add('math-error', short(String(e.message || e).replace(/^KaTeX parse error: /, '')));
      continue;
    }
    if (m.startsWith('$$') && /\n/.test(tex) && !/^\s*\n/.test(tex)) add('math-fence', short(tex.trim().split('\n')[0]));
    if (display) {
      const longest = tex.split(/\\\\|\n/).map((l) => l.replace(/\\(quad|qquad|,|;|!)/g, ' ').replace(/&/g, '').trim()).sort((a, b) => mathWidth(b) - mathWidth(a))[0] || '';
      if (mathWidth(longest) > LONG_MATH) add('long-math', short(longest));
    }
  }
  if (/"\s*\}\s*\]|"\s*\}\s*,\s*\{\s*"/.test(prose)) add('json-debris', short(prose.match(/.{0,40}"\s*\}[\s\S]{0,4}/)[0].trim()));
  return out;
}

// every string a student reads inside a tool call: the question, options, explanations, the problem statement
function strings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'figure' && k !== 'id') strings(x, out);
  return out;
}

const QUESTION_TOOLS = /^(probe|quiz|recall|explain|ask_user_question|predict|practice|problem)/;

export function auditLesson(messages) {
  const findings = [];
  const shape = { questions: 0, plan: false, probedFirst: false, figures: 0 };
  let seenTeaching = false;
  (messages || []).forEach((msg, i) => {
    if (msg?.role !== 'assistant') return;
    const parts = typeof msg.content === 'string' ? [{ type: 'text', text: msg.content }] : msg.content || [];
    for (const p of parts) {
      if (p.type === 'text' && p.text) {
        for (const f of auditText(p.text)) findings.push({ ...f, where: `message ${i + 1}` });
        if (/```mermaid/.test(p.text)) shape.plan = true;
        shape.figures += (p.text.match(/```fbd/g) || []).length;
        if (p.text.trim().length > 200) seenTeaching = true;
      } else if (p.type === 'toolCall' || p.type === 'tool-call' || p.type === 'tool_use') {
        const name = p.name || p.toolName || '';
        const args = p.arguments || p.input || p.args || {};
        if (QUESTION_TOOLS.test(name)) {
          shape.questions += 1;
          if (!seenTeaching && /^probe/.test(name)) shape.probedFirst = true;
        }
        if (/plan/.test(name)) shape.plan = true;
        if (args.figure) shape.figures += 1;
        for (const s of strings(args)) for (const f of auditText(repairLatex(s))) findings.push({ ...f, where: `message ${i + 1}, ${name}` });
      }
    }
  });
  return { findings, shape };
}
