import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkPages, cleanText, estimateTokens } from '../../src/services/ingestion/chunker.js';

const words = (n, prefix = 'w') => Array.from({ length: n }, (_, i) => `${prefix}${i}`).join(' ');

test('short text yields a single chunk with page preserved', () => {
  const c = chunkPages([{ page: 3, text: 'hello world' }]);
  assert.equal(c.length, 1);
  assert.equal(c[0].page, 3);
});

test('long text is split with overlap and chunk size is bounded', () => {
  const chunks = chunkPages([{ page: 1, text: words(2000) }], { chunkTokens: 650, overlapTokens: 100 });
  assert.ok(chunks.length > 3);
  for (const c of chunks) assert.ok(estimateTokens(c.text) <= 650 + 2);
  // overlap: last words of chunk 0 appear at the start of chunk 1
  const tail = chunks[0].text.split(' ').slice(-5).join(' ');
  assert.ok(chunks[1].text.includes(tail));
});

test('chunks never cross page boundaries', () => {
  const chunks = chunkPages([{ page: 1, text: words(50, 'a') }, { page: 2, text: words(50, 'b') }]);
  for (const c of chunks) assert.ok(c.page === 1 ? !c.text.includes('b0') : !c.text.includes('a0'));
});

test('every word is covered (no text lost)', () => {
  const chunks = chunkPages([{ page: null, text: words(1500) }]);
  const joined = new Set(chunks.flatMap((c) => c.text.split(' ')));
  assert.equal(joined.size, 1500);
});

test('empty pages are ignored', () => {
  assert.equal(chunkPages([{ page: 1, text: '   ' }]).length, 0);
});

test('cleanText strips control chars and collapses whitespace', () => {
  assert.equal(cleanText('a\u0000b\r\n\r\n\r\n\r\nc   d'), 'ab\n\nc d');
});
