import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupByUnit, searchParams, SEARCH_LIMIT } from '../server/hub-files.js';
import { searchFiles } from '../server/library.js';

test('every typed word must be in the name or the unit code', () => {
  const p = searchParams('ECU 105 cat');
  assert.match(p, /and=\(or\(name\.ilike\.\*ecu\*,unit_code\.ilike\.\*ecu\*\),or\(name\.ilike\.\*105\*,unit_code\.ilike\.\*105\*\),or\(name\.ilike\.\*cat\*,unit_code\.ilike\.\*cat\*\)\)/);
  assert.match(p, new RegExp(`limit=${SEARCH_LIMIT}$`));
});

test('PostgREST syntax a student types is cut out, and too little to search gives null', () => {
  const p = searchParams('a*b,(c) ; drop');
  assert.ok(!/[;]|\*\*|\(c\)/.test(p.replace(/or\(|\)|\*[a-z0-9]+\*/g, '')), p);
  assert.ok(p.includes('name.ilike.*drop*'));
  assert.equal(searchParams(''), null);
  assert.equal(searchParams('  '), null);
  assert.equal(searchParams('x'), null);
  assert.equal(searchParams('***'), null);
});

test('repeated words count once, and at most six are used', () => {
  assert.equal(searchParams('cat cat CAT').match(/or\(/g).length, 1);
  assert.equal(searchParams('a1 b2 c3 d4 e5 f6 g7 h8').match(/or\(/g).length, 6);
});

test('files are grouped by unit in code order, unit-less files last', () => {
  const g = groupByUnit([
    { id: 1, unit: 'EMM 302', name: 'b' }, { id: 2, unit: 'ECU 105', name: 'a' }, { id: 3, name: 'loose' }, { id: 4, unit: 'EMM 302', name: 'c' },
  ], (c) => (c === 'ECU 105' ? 'Algebra' : ''));
  assert.deepEqual(g.map((x) => x.unit), ['ECU 105', 'EMM 302', '']);
  assert.equal(g[0].title, 'Algebra');
  assert.deepEqual(g[1].files.map((f) => f.id), [1, 4]);
});

test('searchFiles shapes rows with a Discord link, paper flag and the unit title', async () => {
  let asked;
  const rows = [{ id: 9, name: 'ECU 105 CAT 1 2024.pdf', kind: null, size: 10, unit_code: 'ECU 105', channel_id: '1', message_id: '2' }];
  const r = await searchFiles('algebra cat', { select: async (t, p) => { asked = [t, p]; return rows; } });
  assert.equal(asked[0], 'files');
  assert.equal(r.total, 1);
  assert.equal(r.units[0].unit, 'ECU 105');
  assert.ok(r.units[0].title, 'ECU 105 has a title in the catalogue');
  const f = r.units[0].files[0];
  assert.equal(f.paper, true);
  assert.match(f.url, /^https:\/\/discord\.com\/channels\/\d+\/1\/2$/);
  assert.deepEqual(await searchFiles('x', { select: async () => { throw new Error('no call'); } }), { units: [], total: 0 });
});
