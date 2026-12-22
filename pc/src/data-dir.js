// Where this PC keeps its local state: pc/data. Under `node --test` it's a fresh temp folder instead, so a test run
// can never overwrite the running bot's state.json, scan index or announcement progress.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DATA = process.env.NODE_TEST_CONTEXT
  ? pathToFileURL(mkdtempSync(join(tmpdir(), 'hub-pc-test-')) + sep)
  : new URL('../data/', import.meta.url);
