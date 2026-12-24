// The PDF viewer's sizes, zoom and place (lib/pdf-view/size.ts, shared with the laptop app): pure, no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutOf, sizeOf, snap, step, toggle, textSpan, pageWidth, nextZoom, settleZoom, drawScale, placeOf, scrollFor, readBlocks } from '../tutor/src/lib/pdf-view/size.ts';

test('laptops get a side panel, upright phones a sheet, sideways phones the whole screen', () => {
  assert.equal(layoutOf(1366, 768), 'side');
  assert.equal(layoutOf(390, 844), 'sheet');
  assert.equal(layoutOf(768, 1024), 'sheet');
  assert.equal(layoutOf(844, 390), 'flat');
  assert.equal(layoutOf(932, 430), 'flat');
});

test('each stop has a size in px, never past the room there is', () => {
  assert.equal(sizeOf('side', 'small', 1200), 400);
  assert.equal(sizeOf('side', 'half', 1200), 600);
  assert.equal(sizeOf('side', 'full', 1200), 1200);
  assert.equal(sizeOf('side', 'small', 900), 320); // never too narrow to read
  assert.equal(sizeOf('sheet', 'small', 800), 56); // the strip: name and page only
  assert.equal(sizeOf('sheet', 'half', 800), 400);
  assert.equal(sizeOf('sheet', 'full', 800), 800);
  assert.equal(sizeOf('flat', 'half', 800), 800); // sideways there is only full
});

test('letting go glides to the nearest stop; well below the smallest is minimised', () => {
  const s = (px, v = 0, from = 'half') => snap({ layout: 'side', px, room: 1200, velocity: v, from });
  assert.equal(s(620), 'half');
  assert.equal(s(480), 'small');
  assert.equal(s(1000), 'full');
  assert.equal(s(380), 'small');
  assert.equal(s(120), 'min');
  assert.equal(snap({ layout: 'sheet', px: 90, room: 800, velocity: 0, from: 'half' }), 'small');
  assert.equal(snap({ layout: 'sheet', px: 10, room: 800, velocity: 0, from: 'small' }), 'min');
});

test('a quick flick moves one stop that way, however short', () => {
  const s = (px, velocity, from) => snap({ layout: 'side', px, room: 1200, velocity, from }); // px per ms, + is bigger
  assert.equal(s(610, 0.9, 'half'), 'full');
  assert.equal(s(590, -0.9, 'half'), 'small');
  assert.equal(s(390, -0.9, 'small'), 'min');
  assert.equal(s(1200, 0.9, 'full'), 'full');
  assert.equal(s(610, 0.1, 'half'), 'half');
});

test('arrow keys step through the stops and never minimise; double-click swaps half and full', () => {
  assert.equal(step('small', 1), 'half');
  assert.equal(step('half', 1), 'full');
  assert.equal(step('full', 1), 'full');
  assert.equal(step('small', -1), 'small');
  assert.equal(toggle('half'), 'full');
  assert.equal(toggle('full'), 'half');
  assert.equal(toggle('small'), 'half');
});

const item = (str, x, y, width, h = 11) => ({ str, width, height: h, transform: [h, 0, 0, h, x, y] });
test('the words on a page say where its margins are; a scan has none', () => {
  const span = textSpan([item('a line', 60, 700, 475), item('short', 60, 680, 100), item(' ', 0, 0, 595)], 595);
  assert.ok(Math.abs(span.left - (60 / 595 - 0.015)) < 1e-6, `${span.left}`);
  assert.ok(Math.abs(span.right - (535 / 595 + 0.015)) < 1e-6, `${span.right}`);
  assert.deepEqual(textSpan([], 595), { left: 0, right: 1 });
  assert.deepEqual(textSpan([item('4', 290, 30, 6)], 595), { left: 0, right: 1 }); // a page number is not a text column
  assert.deepEqual(textSpan([item('wide', -20, 700, 700)], 595), { left: 0, right: 1 });
});

test('zoom stops: whole page, text width, 150%, 200%', () => {
  const o = { paneW: 390, paneH: 700, ratio: 1.414, span: { left: 0.1, right: 0.9 } };
  assert.equal(pageWidth('page', { ...o, paneH: 400 }), Math.floor(384 / 1.414)); // 8 px air each side
  assert.equal(pageWidth('page', o), 374); // never wider than the pane
  assert.equal(pageWidth('text', o), Math.floor(374 / 0.8));
  assert.equal(pageWidth(1.5, o), 561);
  assert.equal(pageWidth(2, o), 748);
  assert.equal(pageWidth('text', { ...o, paneW: 1400 }), 1000); // a wide screen doesn't blow the words up
  assert.equal(pageWidth(1.5, { ...o, paneW: 1400 }), 1350); // percentages are of the comfortable width (900)
  assert.equal(nextZoom('page', 1), 'text');
  assert.equal(nextZoom('text', 1), 1.5);
  assert.equal(nextZoom(1.5, 1), 2);
  assert.equal(nextZoom(2, 1), 2);
  assert.equal(nextZoom('page', -1), 'page');
  assert.equal(nextZoom(1.7, -1), 1.5); // from a pinch between stops
  assert.equal(nextZoom(1.7, 1), 2);
  assert.equal(nextZoom(1.3, -1), 'text');
  assert.equal(nextZoom(2.6, 1), 2.6);
  assert.equal(nextZoom(2.6, -1), 2);
});

test('a pinch lands on a stop when it is close to one, and stays inside 50% to 400%', () => {
  const o = { paneW: 390, paneH: 700, ratio: 1.414, span: { left: 0.1, right: 0.9 } };
  assert.equal(settleZoom(565, o), 1.5);
  assert.equal(settleZoom(470, o), 'text');
  assert.equal(settleZoom(650, o), 650 / 374);
  assert.equal(settleZoom(90, o), 'page');
  assert.equal(settleZoom(9000, o), 4);
});

test('pages are drawn at the phone screen\'s own sharpness until that costs too much memory', () => {
  assert.equal(drawScale({ width: 390, ratio: 1.414, dpr: 3 }), 3);
  assert.equal(drawScale({ width: 390, ratio: 1.414, dpr: 4 }), 3);
  const s = drawScale({ width: 1500, ratio: 1.414, dpr: 3 });
  assert.ok(s < 3 && s >= 1 && 1500 * 1500 * 1.414 * s * s <= 8e6 + 1, `${s}`);
});

test('your place is a page and how far down it: it survives any change of size', () => {
  const at = (w) => Array.from({ length: 8 }, (_, i) => ({ n: i + 1, top: i * (w * 1.414 + 12), height: w * 1.414 }));
  const place = placeOf(at(374), 5 * (374 * 1.414 + 12) + 150);
  assert.equal(place.page, 6);
  const top = scrollFor(at(736), place);
  const back = placeOf(at(736), top);
  assert.equal(back.page, 6);
  assert.ok(Math.abs(back.part - place.part) < 0.001);
  assert.deepEqual(placeOf(at(374), 0), { page: 1, part: 0 });
  assert.equal(placeOf(at(374), 374 * 1.414 + 6).page, 2); // in the gap between two pages: the next one
  assert.equal(scrollFor([], place), 0);
});

test('Read as text: lines join into paragraphs, a hole between them is a picture', () => {
  const items = [
    item('KENYATTA UNIVERSITY', 180, 780, 200, 14),
    item('QUESTION 1 (20 MARKS)', 60, 740, 140),
    item('A beam of span 6 m carries a load', 60, 723, 475), item('over its whole length.', 60, 706, 120),
    item('(a) Find the reactions.', 60, 689, 140),
    item('Figure 1', 200, 500, 50),
    item('Left', 60, 480, 20), item('right', 84, 480, 24), // two pieces of one line
  ];
  const b = readBlocks(items, 842);
  assert.deepEqual(b.filter((x) => x.text).map((x) => x.text), ['KENYATTA UNIVERSITY', 'QUESTION 1 (20 MARKS)', 'A beam of span 6 m carries a load over its whole length.', '(a) Find the reactions.', 'Figure 1', 'Left right']);
  const pics = b.filter((x) => x.picture);
  assert.ok(pics.some((p) => p.picture[0] < 0.25 && p.picture[1] > 0.38), JSON.stringify(pics)); // from the page's top, 0 to 1
  assert.ok(b.findIndex((x) => x.picture) > b.findIndex((x) => x.text === '(a) Find the reactions.'));
  assert.deepEqual(readBlocks([], 842), []); // a scan: no words to show
  assert.equal(readBlocks([item('beam-', 60, 700, 475), item('column joint', 60, 684, 90)], 842)[0].text, 'beam-column joint');
});
