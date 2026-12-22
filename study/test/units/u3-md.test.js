// fixplan-j U3 (§3.9, D14): one renderer for tutor text. ASCII art keeps its shape, Mermaid becomes a drawing,
// fbd blocks become the drawn and solved figure, half-streamed fences stay code, and nothing in the text runs.
//
// Contract (study/web/src/md/render.js, plain JS, runs in Node and in the browser):
//   renderMarkdown(src, { streaming = false } = {}) -> HTML string
//     code blocks  -> <pre class="md-code"><code>…</code></pre> with a <button class="md-copy"> beside it
//     ```mermaid   -> <div class="md-mermaid" data-src="…"> (Markdown.jsx draws it to SVG, mermaid loaded lazily)
//     ```fbd       -> <figure class="md-fbd" data-spec="…"> holding the SVG from tutor/src/lib/mechanics
//     $…$ / $$…$$  -> KaTeX
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../../web/src/md/render.js';

const fence = (lang, body) => `\`\`\`${lang}\n${body}\n\`\`\``;
const ASCII = '   12 kN\n     |\n     v\n A===+=========B\n ^             o\nR_A = 8 kN    R_B';
const BEAM = '{"kind":"beam","length":6,"unit":"m","force_unit":"kN","loads":[{"type":"point","x":2,"value":12}]}';
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

test('ASCII art keeps every newline and space', () => {
  const html = renderMarkdown(`Here is the beam:\n\n${fence('', ASCII)}`);
  const pre = html.match(/<pre class="md-code"><code[^>]*>([\s\S]*?)<\/code><\/pre>/);
  assert.ok(pre, 'no md-code block');
  assert.equal(decode(pre[1]).replace(/\n$/, ''), ASCII);
  assert.match(html, /<button[^>]*class="md-copy"/);
});

test('a right size with the other sign asks to check the direction', () => {
  const joint = (AB) => renderMarkdown(fence('fbd', `{"kind":"joint","members":[{"label":"AB","angle":225},{"label":"AC","angle":315}],"loads":[{"value":10,"angle":270}],"claimed":{"AB":${AB}}}`));
  assert.match(joint(7.07), /Check the direction: AB is stated as 7\.07, Crux gets -7\.071/);
  assert.match(joint(9), /The text and the solver disagree: AB is stated as 9/);
  assert.ok(!joint(-7.07).includes('md-fbd-miss'));
});

test('a Mermaid block that would load a picture is shown as text, not drawn', () => {
  for (const src of ['graph TD\n a["<img src=https://x.test/?d=notes>"]', 'graph TD\n a@{ img: "https://x.test/p.png" }', 'graph TD\n a["![x](https://x.test/p.png)"]', 'graph TD\n a-->b\n style a fill:url(https://x.test/p)']) {
    const html = renderMarkdown(fence('mermaid', src));
    assert.ok(!html.includes('md-mermaid'), src);
    assert.match(html, /would load a picture/);
    assert.ok(!/<img/i.test(html));
  }
});

test('a Mermaid block is handed to the drawer, not shown as text lines', () => {
  const src = 'flowchart LR\n  A[Cut at x] --> B[Left part]\n  B --> C[Sum of forces]';
  const html = renderMarkdown(fence('mermaid', src));
  const m = html.match(/<div class="md-mermaid" data-src="([^"]*)"/);
  assert.ok(m, 'no md-mermaid block');
  assert.equal(decode(m[1]), src);
  assert.doesNotMatch(html, /<p>[^<]*flowchart LR/);
});

test('an fbd beam becomes the drawn, solved figure with its moment diagram', () => {
  const html = renderMarkdown(`Look:\n\n${fence('fbd', BEAM)}\n\nNow cut at x = 3 m.`);
  assert.match(html, /<figure class="md-fbd"[^>]*data-spec="/);
  assert.match(html, /<svg[\s\S]*<\/svg>/);
  assert.match(decode(html), /max \|M\|/, 'no bending moment result');
  assert.match(decode(html), /8 kN/, 'R_A = 8 kN not shown');
  assert.match(html, /Now cut at x = 3 m\./);
});

test('a bad fbd spec says so and keeps the source', () => {
  const html = renderMarkdown(fence('fbd', '{"kind":"beam","length":-1}'));
  assert.match(html, /could not be drawn/i);
  assert.match(html, /<pre class="md-code">/);
});

test('a fence still streaming in renders as plain code, never an error or a figure', () => {
  const html = renderMarkdown(`Drawing it:\n\n\`\`\`fbd\n{"kind":"beam","len`, { streaming: true });
  assert.doesNotMatch(html, /could not be drawn/i);
  assert.doesNotMatch(html, /md-fbd/);
  assert.match(html, /<pre class="md-code">/);
});

test('maths is typeset', () => {
  assert.match(renderMarkdown('Shear is $V = R_A - 12$ here.'), /class="katex/);
  assert.match(renderMarkdown('$$M(x) = 8x$$'), /katex-display/);
});

test('headings, lists and bold work', () => {
  const html = renderMarkdown('## Step 1\n\n- **Cut** the beam\n- Sum the forces');
  assert.match(html, /<h2[^>]*>Step 1<\/h2>/);
  assert.match(html, /<li><strong>Cut<\/strong> the beam<\/li>/);
});

test('text never becomes markup', () => {
  const html = renderMarkdown('<img src=x onerror=alert(1)> and <script>alert(1)</script>');
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /&lt;script&gt;/);
});
