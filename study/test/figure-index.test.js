import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figuresOnPages, indexMarkdown, compact } from '../server/figure-index.js';

test('a caption wins over an earlier mention of the same figure', () => {
  const pages = [
    'The types of butt joints are illustrated in Fig. 8.1. The selection depends on thickness.',
    'Some text here about joints.\nFig. 8.1 Types of butt joints\nmore text',
  ];
  assert.deepEqual(figuresOnPages(pages).figures, [{ page: 2, label: 'Fig. 8.1', caption: 'Types of butt joints' }]);
});

test('Figure / FIG / dashes are read; mentions, problem statements and table numbers are left out', () => {
  const pages = [
    'Vernier scales are read as shown below.\nFIGURE 3-2: Vernier calliper\n',
    'as shown in Figure 4 the dial gauge\nFig. 2.64 Obtain K from the chart\nFig. 240\nFig. 5.1 Dial gauge     12.5 mm',
  ];
  assert.deepEqual(figuresOnPages(pages).figures, [
    { page: 1, label: 'Fig. 3.2', caption: 'Vernier calliper' },
    { page: 2, label: 'Fig. 5.1', caption: 'Dial gauge' },
  ]);
});

test('pages with no text are listed as scanned', () => {
  const r = figuresOnPages(['  ', 'Fig. 1 Micrometer screw gauge with ratchet', '', '\n']);
  assert.deepEqual(r.scanned, [1, 3, 4]);
  assert.equal(r.figures[0].page, 2);
});

test('the markdown lists each file, figures by page, and the scanned pages', () => {
  const md = indexMarkdown('EMM 305', [
    { name: 'b.pdf', figures: [], scanned: [1, 2] },
    { name: 'a.pdf', figures: [{ page: 12, label: 'Fig. 3.2', caption: 'Vernier calliper' }], scanned: [3, 4, 5, 9] },
  ]);
  assert.ok(md.indexOf('## a.pdf') < md.indexOf('## b.pdf'));
  assert.ok(md.includes('- p. 12: Fig. 3.2 Vernier calliper'));
  assert.ok(md.includes('Scanned pages with no text: 3-5, 9'));
  assert.ok(md.includes('2 scanned pages have no text'));
  assert.equal(compact([1, 2, 3, 7]), '1-3, 7');
});
