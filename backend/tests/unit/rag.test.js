import test from 'node:test';
import assert from 'node:assert/strict';
import { selectChunks } from '../../src/services/rag/retrieval.js';
import { buildContext, buildCitations } from '../../src/services/rag/generate.js';
import { checkFileSecurity, detectType } from '../../src/services/ingestion/parsers.js';
import { withRetry, createThrottle } from '../../src/utils/retry.js';
import { normalize } from '../../src/services/ai/providers.js';

const row = (o) => ({ document_id: 'd1', chunk_text: 'text '.repeat(40), score: 0.9, metadata: {}, title: 'Doc', file_name: 'a.pdf', ...o });

test('selectChunks applies threshold, dedupes and caps', () => {
  const rows = [row({ score: 0.9 }), row({ score: 0.8 }), row({ score: 0.3, chunk_text: 'low' }), row({ score: 0.7, chunk_text: 'other '.repeat(30) })];
  const out = selectChunks(rows, { topK: 5, threshold: 0.5 });
  assert.equal(out.length, 2); // duplicate + below-threshold removed
  assert.equal(selectChunks(rows, { topK: 1, threshold: 0.5 }).length, 1);
});

test('selectChunks returns empty when nothing passes threshold (controlled no-info path)', () => {
  assert.equal(selectChunks([row({ score: 0.1 })], { topK: 5, threshold: 0.55 }).length, 0);
});

test('context marks sources and keeps page numbers', () => {
  const ctx = buildContext([row({ metadata: { page: 4 }, title: 'Leave "Policy"' })]);
  assert.match(ctx, /<source id="1"/);
  assert.match(ctx, /page="4"/);
  assert.ok(!ctx.includes('"Policy"'), 'quotes in titles are escaped');
});

test('citations are deduplicated per document+page', () => {
  const c = buildCitations([row({ metadata: { page: 1 } }), row({ metadata: { page: 1 } }), row({ metadata: { page: 2 } })]);
  assert.equal(c.length, 2);
});

test('file security: magic bytes must match type', () => {
  assert.equal(checkFileSecurity(Buffer.from('%PDF-1.7 ...'), 'pdf'), null);
  assert.ok(checkFileSecurity(Buffer.from('MZ\x90\x00 exe'), 'pdf'));
  assert.equal(checkFileSecurity(Buffer.from([0x50, 0x4b, 3, 4, 0]), 'docx'), null);
  assert.ok(checkFileSecurity(Buffer.from('plain'), 'xlsx'));
  assert.ok(checkFileSecurity(Buffer.from([65, 0, 66]), 'txt'));
  assert.ok(checkFileSecurity(Buffer.alloc(0), 'txt'));
});

test('detectType only allows supported extensions', () => {
  assert.equal(detectType('A.PDF'), 'pdf');
  assert.equal(detectType('x.exe'), null);
  assert.equal(detectType('x.pdf.exe'), null);
});

test('withRetry retries retryable errors with backoff then succeeds', async () => {
  let n = 0;
  const r = await withRetry(async () => { if (++n < 3) throw Object.assign(new Error('x'), { status: 429 }); return 'ok'; }, { baseMs: 1, maxMs: 2 });
  assert.equal(r, 'ok');
  assert.equal(n, 3);
});

test('withRetry does not retry non-retryable errors', async () => {
  let n = 0;
  await assert.rejects(withRetry(async () => { n++; throw Object.assign(new Error('bad'), { status: 400 }); }, { baseMs: 1 }));
  assert.equal(n, 1);
});

test('throttle enforces minimum spacing', async () => {
  const t = createThrottle(40);
  const stamps = [];
  await Promise.all([1, 2, 3].map(() => t(async () => stamps.push(Date.now()))));
  assert.ok(stamps[1] - stamps[0] >= 35 && stamps[2] - stamps[1] >= 35);
});

test('normalize returns unit vectors', () => {
  const v = normalize([3, 4]);
  assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-9);
});
