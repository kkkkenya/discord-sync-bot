import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchAttachments } from '../src/convert.js';

const urls = (files, atts) => matchAttachments(files, atts).map((m) => m?.url);

test('photos that share a name each get their own attachment', () => {
  const files = [{ name: 'image.jpg', size: 10 }, { name: 'image.jpg', size: 20 }, { name: 'image.jpg', size: 30 }];
  const atts = [{ filename: 'image.jpg', size: 10, url: 'a' }, { filename: 'image.jpg', size: 20, url: 'b' }, { filename: 'image.jpg', size: 30, url: 'c' }];
  assert.deepEqual(urls(files, atts), ['a', 'b', 'c']);
});

test('size decides between photos of the same name, whatever order they are in', () => {
  const files = [{ name: 'image.jpg', size: 99 }, { name: 'image.jpg', size: 10 }];
  const atts = [{ filename: 'image.jpg', size: 10, url: 'a' }, { filename: 'image.jpg', size: 20, url: 'b' }];
  assert.deepEqual(urls(files, atts), ['b', 'a']);
});

test('same name and same size still uses each attachment once', () => {
  const files = [{ name: 'image.jpg', size: 10 }, { name: 'image.jpg', size: 10 }];
  const atts = [{ filename: 'image.jpg', size: 10, url: 'a' }, { filename: 'image.jpg', size: 10, url: 'b' }];
  assert.deepEqual(urls(files, atts), ['a', 'b']);
});

test('spaces turned to underscores and renamed files are still found', () => {
  const files = [{ name: 'my notes.jpg', size: 1 }, { name: 'renamed.jpg', size: 7 }];
  const atts = [{ filename: 'other.jpg', size: 7, url: 'b' }, { filename: 'my_notes.jpg', size: 2, url: 'a' }];
  assert.deepEqual(urls(files, atts), ['a', 'b']);
});

test('a file with no attachment left gets nothing, not a repeat', () => {
  const files = [{ name: 'image.jpg', size: 10 }, { name: 'image.jpg', size: 20 }];
  assert.deepEqual(urls(files, [{ filename: 'image.jpg', size: 10, url: 'a' }]), ['a', undefined]);
});
