import test from 'node:test';
import assert from 'node:assert/strict';

// Configure BEFORE importing the modules (env.js reads process.env once at import).
Object.assign(process.env, {
  LLM_PROVIDERS: 'groq,openai',
  GROQ_API_KEY: 'k-groq',
  GROQ_MODEL: 'groq-model',
  OPENAI_API_KEY: 'k-openai',
  OPENAI_MODEL: 'openai-model',
  EMBED_PROVIDER: 'openai',
  EMBED_MODEL: 'embed-model',
  EMBED_DIMS: '4',
  EMBED_API_KEY: 'k-embed',
  EMBED_TASK_STYLE: 'jina',
  AI_MIN_INTERVAL_MS: '0',
  AI_RETRY_BASE_MS: '1',
  LLM_TIMEOUT_MS: '5000',
});
const { generateAnswer, embedTexts } = await import('../../src/services/ai/providers.js');
const { env, assertRuntimeEnv } = await import('../../src/config/env.js');

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });

const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const chatOk = (text) => reply(200, { choices: [{ message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
const args = { system: 'sys', messages: [{ role: 'user', content: 'hi' }] };

test('chain order comes from LLM_PROVIDERS and each provider gets its own model/key', () => {
  assert.deepEqual(env.llm.providers.map((p) => [p.name, p.model, p.apiKey]), [
    ['groq', 'groq-model', 'k-groq'],
    ['openai', 'openai-model', 'k-openai'],
  ]);
});

test('first provider answers when healthy (OpenAI-compatible request shape)', async () => {
  const calls = [];
  globalThis.fetch = async (url, opts) => { calls.push({ url: String(url), opts, body: JSON.parse(opts.body) }); return chatOk('from groq'); };
  const out = await generateAnswer(args);
  assert.equal(out.text, 'from groq');
  assert.equal(out.provider, 'groq');
  assert.equal(out.inputTokens, 10);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /api\.groq\.com\/openai\/v1\/chat\/completions$/);
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer k-groq');
  assert.equal(calls[0].body.model, 'groq-model');
  assert.ok('max_tokens' in calls[0].body);
});

test('falls back to the next provider when the first keeps failing (429)', async () => {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push(String(url));
    return String(url).includes('groq.com') ? reply(429, { error: 'rate limited' }) : chatOk('from openai');
  };
  const out = await generateAnswer(args);
  assert.equal(out.provider, 'openai');
  assert.equal(out.text, 'from openai');
  assert.equal(calls.filter((u) => u.includes('groq.com')).length, 2, 'one retry before failing over');
  assert.match(calls.at(-1), /api\.openai\.com\/v1\/chat\/completions$/);
});

test('OpenAI requests use max_completion_tokens', async () => {
  let body;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('groq.com')) return reply(401, { error: 'bad key' });
    body = JSON.parse(opts.body);
    return chatOk('ok');
  };
  await generateAnswer(args);
  assert.ok('max_completion_tokens' in body);
  assert.ok(!('max_tokens' in body));
});

test('throws the last error when every provider fails', async () => {
  globalThis.fetch = async () => reply(401, { error: 'nope' });
  await assert.rejects(() => generateAnswer(args), (e) => e.status === 401);
});

test('openai-compatible embeddings: sends dimensions, restores order, normalises', async () => {
  let sent;
  globalThis.fetch = async (url, opts) => {
    sent = { url: String(url), body: JSON.parse(opts.body), auth: opts.headers.Authorization };
    return reply(200, { data: [{ index: 1, embedding: [0, 2, 0, 0, 9] }, { index: 0, embedding: [3, 0, 4, 0, 9] }] });
  };
  const vecs = await embedTexts(['a', 'b'], 'document');
  assert.equal(sent.body.dimensions, 4);
  assert.equal(sent.body.task, 'retrieval.passage');
  assert.equal(sent.auth, 'Bearer k-embed');
  assert.match(sent.url, /\/embeddings$/);
  assert.deepEqual(vecs[0], [0.6, 0, 0.8, 0]); // index 0 first, truncated to 4 dims and unit length
  assert.deepEqual(vecs[1], [0, 1, 0, 0]);
});

test('jina task style: questions are embedded with task=retrieval.query', async () => {
  let body;
  globalThis.fetch = async (_url, opts) => { body = JSON.parse(opts.body); return reply(200, { data: [{ index: 0, embedding: [1, 0, 0, 0] }] }); };
  await embedTexts(['what is the leave policy?'], 'query');
  assert.equal(body.task, 'retrieval.query');
});

test('embeddings shorter than EMBED_DIMS are rejected instead of padded', async () => {
  globalThis.fetch = async () => reply(200, { data: [{ index: 0, embedding: [1, 2] }] });
  await assert.rejects(() => embedTexts(['a']), /dimensions/);
});

test('assertRuntimeEnv names missing keys and unknown providers', () => {
  const saved = { db: env.databaseUrl, jwt: env.jwtSecret, chain: env.llm.providers };
  env.databaseUrl = 'postgres://x';
  env.jwtSecret = 'x'.repeat(30);
  try {
    assert.doesNotThrow(() => assertRuntimeEnv());
    env.llm.providers = [{ name: 'groq', type: 'openai-compat', model: 'm', keyVar: 'GROQ_API_KEY', apiKey: undefined }];
    assert.throws(() => assertRuntimeEnv(), /GROQ_API_KEY/);
    env.llm.providers = [{ name: 'foo', type: 'unknown' }];
    assert.throws(() => assertRuntimeEnv(), /unknown provider "foo"/);
  } finally {
    env.databaseUrl = saved.db;
    env.jwtSecret = saved.jwt;
    env.llm.providers = saved.chain;
  }
});
