import test from 'node:test';
import assert from 'node:assert/strict';
import { plain } from '../src/posts.js';
import { tipPost, TIPS } from '../src/crux.js';

test('daily posts carry no ** (Discord showed them literally)', () => {
  assert.equal(plain('**Answer: B** the **load** is **unbalanced'), 'Answer: B the load is unbalanced');
  assert.equal(plain('## Heading\ntext'), 'Heading\ntext');
  assert.equal(plain('x * y = 2*3'), 'x * y = 2*3'); // single stars (maths) stay
  assert.equal(plain('https://example.com/a__b'), 'https://example.com/a__b'); // links stay whole
  assert.equal(plain(undefined), '');
  for (const t of TIPS) assert.ok(!tipPost(t).includes('**'));
});
