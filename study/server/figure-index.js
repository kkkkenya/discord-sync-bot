// Figure index for Hub notes (owner, 2026-12-10: "citation is better than including the image, so it just opens on
// that page with the side"). Pure: page texts in, the figures each page holds out. tools/figure-index.js runs it over
// PDFs and writes "<unit> figure index.md", which the tutor reads to cite "file, p. N, Fig. X" so the sidebar opens
// the note on that page (lib/document-refs.ts reads the page from the citation).

// "Fig. 3.2 Vernier calliper", "Figure 8.13: Pressure plate", "FIG 4-1 Dial gauge"
const CAPTION = /\b(fig(?:ure)?s?\.?)[ \t]*(\d{1,3}(?:[.\-]\d{1,3}){0,2}[a-z]?)\b[ \t]*[:.\-–—)]?[ \t]*([^\n]{0,90})/gi;
// words that mean the line points at a figure rather than being its caption
const REFERENCE = /^(shows?|illustrat|is shown|as shown|below|above|and\b|to\b|in\b|of\b|for\b|is\b|are\b|gives?|represents?|depicts?|,)/i;

// a problem statement, not a title: "Find the force", "Obtain K from"
const INSTRUCTION = /^(the|this|these|consider|at|from|it|we|a|an|find|obtain|determine|express|calculate|compute|solve|show|draw|sketch|use|assume|repeat|explain|what|how|if|when|given|let)\b/i;
const looksLikeTitle = (s) => s.length >= 4 && !INSTRUCTION.test(s) && (s.match(/[A-Za-z]{2,}/g) || []).length >= 1 && (s.replace(/[^A-Za-z]/g, '').length / s.length) > 0.6;

const tidy = (s) => s.replace(/\s+/g, ' ').replace(/[\s,;:.\-–—]+$/, '').trim();

/**
 * pages: array of page texts (index 0 = page 1). Returns { figures: [{ page, label, caption }], scanned: [pages] }.
 * One entry per captioned figure: the page where its caption is (a line that starts with the label, followed by a
 * title). Figures only mentioned in the text, and problem statements that open "Fig. 2 Find ...", are left out.
 */
export function figuresOnPages(pages) {
  const best = new Map(); // label -> { page, label, caption, score }
  const scanned = [];
  pages.forEach((text, i) => {
    const page = i + 1;
    const t = String(text || '');
    if (t.replace(/\s/g, '').length < 20) { scanned.push(page); return; }
    for (const m of t.matchAll(CAPTION)) {
      const label = `Fig. ${m[2].replace(/-/g, '.')}`;
      if (/^\d+$/.test(m[2]) && Number(m[2]) > 60) continue; // "Fig 240" is a number in a table, not a figure
      const rest = tidy(m[3].split(/\s{3,}|\.\s/)[0]); // a layout column gap or a sentence end ends the caption
      const lineStart = m.index === 0 || /\n[ \t]*$/.test(t.slice(Math.max(0, m.index - 40), m.index));
      const isCaption = !REFERENCE.test(rest) && /^[A-Z]/.test(rest) && looksLikeTitle(rest);
      const score = (lineStart ? 2 : 0) + (isCaption ? 2 : 0);
      if (!isCaption || !lineStart) continue;
      const caption = rest.replace(/\s+(fig(ure)?s?\.?\s*\d.*)$/i, '').slice(0, 70);
      const prev = best.get(label);
      if (!prev || score > prev.score) best.set(label, { page, label, caption, score });
    }
  });
  const figures = [...best.values()].sort((a, b) => a.page - b.page || a.label.localeCompare(b.label, 'en', { numeric: true }))
    .map(({ page, label, caption }) => ({ page, label, caption }));
  return { figures, scanned };
}

/** The markdown index for one unit: files in name order, one line per figure, scanned pages named so nobody looks there. */
export function indexMarkdown(unit, files) {
  const out = [
    `# ${unit} figure index`,
    '',
    'Which figure is on which page of the Hub notes. Cite the file name and page, for example',
    '"(EMM 305 notes, p. 12, Fig. 3.2)", and the note opens beside the lesson on that page.',
    '',
  ];
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    const { figures, scanned } = f;
    out.push(`## ${f.name}`, '');
    if (!figures.length) out.push(scanned.length ? `No figure captions found (${scanned.length} scanned pages have no text).` : 'No figure captions found.');
    for (const g of figures) out.push(`- p. ${g.page}: ${g.label}${g.caption ? ` ${g.caption}` : ''}`);
    if (figures.length && scanned.length) out.push(`- Scanned pages with no text: ${compact(scanned)}`);
    out.push('');
  }
  return out.join('\n');
}

// 1,2,3,7 -> "1-3, 7"
export function compact(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(j > i ? `${nums[i]}-${nums[j]}` : String(nums[i]));
    i = j;
  }
  return out.join(', ');
}
