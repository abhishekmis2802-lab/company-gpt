import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, {
  LLM_PROVIDERS: 'ollama',
  OLLAMA_MODEL: 'test-model',
  OLLAMA_URL: 'http://ollama.test',
  AI_MIN_INTERVAL_MS: '0',
  AI_RETRY_BASE_MS: '1',
});
const { findUnverified, answerWithContext, cleanAnswer } = await import('../../src/services/rag/generate.js');

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });

const chunks = [{
  document_id: 'd1', title: 'HR Policy', metadata: {},
  chunk_text: 'Employees get 24 days of paid leave per year. A salary advance is up to $1,500 (max 10% of salary). Contact hr@acme.com. Rate 12.5%.',
}];

test('findUnverified: values present in the source pass', () => {
  assert.deepEqual(findUnverified('**Summary:** 24 days, advance up to $1,500 or 10%, rate 12.5%. Mail HR@ACME.com', chunks), []);
});

test('findUnverified: changed numbers and emails are caught', () => {
  assert.deepEqual(findUnverified('25 days, advance $2,000, mail hr@other.com', chunks).sort(), ['2,000', '25', 'hr@other.com']);
});

test('findUnverified ignores list/heading numbering and the Source line', () => {
  const answer = '## 1. Leave\n**2. Advance**\n3. Apply early\n- 24 days\n**Source:** Policy 2031';
  assert.deepEqual(findUnverified(answer, chunks), []);
});

function stubOllama(replies, seen) {
  let i = 0;
  globalThis.fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    seen.push(body.messages);
    const content = replies[Math.min(i++, replies.length - 1)];
    return { ok: true, status: 200, json: async () => ({ message: { content }, prompt_eval_count: 10, eval_count: 5 }) };
  };
}

test('answerWithContext retries once when the model invents a value, then returns the corrected answer', async () => {
  const seen = [];
  stubOllama(['Summary: you get 25 days.', 'Summary: you get 24 days.'], seen);
  const out = await answerWithContext({ question: 'leave?', chunks, history: [] });
  assert.equal(out.text, 'Summary: you get 24 days.');
  assert.equal(seen.length, 2);
  assert.match(seen[1].at(-1).content, /25/);
  assert.equal(out.inputTokens, 20);
});

test('answerWithContext appends a visible warning when values still cannot be verified', async () => {
  const seen = [];
  stubOllama(['You get 99 days.'], seen);
  const out = await answerWithContext({ question: 'leave?', chunks, history: [] });
  assert.equal(seen.length, 2);
  assert.match(out.text, /Please verify these values.*99/);
});

test('answerWithContext makes a single call when everything checks out', async () => {
  const seen = [];
  stubOllama(['You get 24 days.'], seen);
  const out = await answerWithContext({ question: 'leave?', chunks, history: [] });
  assert.equal(seen.length, 1);
  assert.equal(out.text, 'You get 24 days.');
});

test('cleanAnswer turns a Markdown table with <br> into nested bullets and removes HTML', () => {
  const md = '| Option | Steps |\n|---|---|\n| A - Exe | 1. Build it.<br>2. Copy\u2011it. |\nDone<br>now';
  const out = cleanAnswer(md);
  assert.ok(!/<br|\|/.test(out));
  assert.match(out, /- \*\*A - Exe\*\*/);
  assert.match(out, /\*\*Steps:\*\*/);
  assert.match(out, /    - 2\. Copy-it\./);
  assert.match(out, /Done\nnow/);
});
