// A dropped byte range is asked for again (audit 5: H5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retry } from '../web/src/retry.js';

test('tries again after a failure, and gives up after the last wait', async () => {
  let n = 0;
  assert.equal(await retry(async () => { if (++n < 2) throw new Error('blip'); return 'ok'; }, [0, 0]), 'ok');
  assert.equal(n, 2);
  n = 0;
  await assert.rejects(retry(async () => { n++; throw new Error('down'); }, [0, 0]), /down/);
  assert.equal(n, 3);
});
