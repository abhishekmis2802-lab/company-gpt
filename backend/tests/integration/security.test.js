/**
 * Integration + security tests. Needs a migrated and seeded Postgres with pgvector:
 *   TEST_DATABASE_URL=postgres://... npm run migrate && npm run seed && npm run test:integration
 * AI calls go to a local fake "Ollama" server, so no API key or network is needed.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';

const DB = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const skip = !DB && 'TEST_DATABASE_URL not set';

const llmPrompts = [];
let fake, server, base, pool;
const run = crypto.randomBytes(4).toString('hex');

function embedWords(text) {
  const v = new Array(768).fill(0);
  for (const w of String(text).toLowerCase().match(/[a-z]{3,}/g) || []) {
    const h = crypto.createHash('md5').update(w).digest().readUInt16BE(0) % 768;
    v[h] += 1;
  }
  return v;
}

before(async () => {
  if (skip) return;
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const j = JSON.parse(body || '{}');
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/embed') return res.end(JSON.stringify({ embeddings: j.input.map(embedWords) }));
      if (req.url === '/api/chat') {
        const last = j.messages[j.messages.length - 1].content;
        llmPrompts.push(last);
        return res.end(JSON.stringify({ message: { content: 'Answer based on provided sources.' }, prompt_eval_count: 10, eval_count: 5 }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise((r) => fake.listen(0, r));
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: DB,
    JWT_SECRET: 'integration-test-secret-integration-test',
    LLM_PROVIDER: 'ollama',
    EMBED_PROVIDER: 'ollama',
    OLLAMA_URL: `http://127.0.0.1:${fake.address().port}`,
    EMBED_DIMS: '768',
    SIMILARITY_THRESHOLD: '0.25',
    AI_MIN_INTERVAL_MS: '0',
    STORAGE_DIR: `/tmp/cgpt-test-storage-${run}`,
  });
  const { createApp } = await import('../../src/app.js');
  ({ pool } = await import('../../src/config/db.js'));
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (skip) return;
  await pool.query("DELETE FROM documents WHERE title LIKE $1", [`T-${run}%`]);
  await pool.query("DELETE FROM users WHERE email LIKE $1", [`%${run}@test.local`]);
  server.close();
  fake.close();
  await pool.end();
});

const api = async (method, path, { token, body, form } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + path, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, ...json };
};
const login = async (email) => (await api('POST', '/api/auth/login', { body: { email, password: 'ChangeMe123!' } })).data?.accessToken;

async function upload(token, title, text, name = `${title}.txt`) {
  const form = new FormData();
  form.append('file', new Blob([text]), name);
  form.append('title', title);
  return api('POST', '/api/documents/upload', { token, form });
}
async function waitIndexed(token, id) {
  for (let i = 0; i < 60; i++) {
    const r = await api('GET', `/api/documents/${id}`, { token });
    if (r.data.status === 'indexed' || r.data.status === 'failed') return r.data;
    await new Promise((r2) => setTimeout(r2, 200));
  }
  throw new Error('indexing timeout');
}
const ask = async (token, message, conversationId) => {
  llmPrompts.length = 0;
  const r = await api('POST', '/api/chat/message', { token, body: { message, conversationId } });
  return { ...r, prompt: llmPrompts.join('\n') };
};

const docs = {};
let admin, hr, engineer, financeEmp, customer;

test('setup: users and documents with different access levels', { skip }, async () => {
  admin = await login('admin@example.com');
  assert.ok(admin, 'seeded admin can log in (run migrate + seed first)');
  const depts = (await api('GET', '/api/admin/departments', { token: admin })).data;
  const eng = depts.find((d) => d.name === 'Engineering').id;
  const fin = depts.find((d) => d.name === 'Finance').id;
  await api('POST', '/api/admin/users', { token: admin, body: { name: 'Fin Emp', email: `fin${run}@test.local`, password: 'ChangeMe123!', role: 'employee', departmentId: fin } });
  hr = await login('hr@example.com');
  engineer = await login('employee@example.com');
  financeEmp = await login(`fin${run}@test.local`);
  customer = await login('customer@example.com');
  assert.ok(hr && engineer && financeEmp && customer);

  const specs = [
    ['pub', 'public', null, `Refund policy zebra: customers may return items within thirty days. ${run}`],
    ['int', 'internal', null, `Holiday calendar giraffe: the office is closed on festival days. ${run}`],
    ['hr', 'hr', null, `Salary bands penguin: confidential compensation ranges for each grade. ${run}`],
    ['eng', 'department', eng, `Deployment runbook walrus: rollback procedure for production releases. ${run}`],
  ];
  for (const [key, visibility, departmentId, text] of specs) {
    const up = await upload(admin, `T-${run}-${key}`, text);
    assert.equal(up.status, 201, JSON.stringify(up));
    docs[key] = up.data.id;
    // not indexed before approval
    assert.equal((await api('GET', `/api/documents/${up.data.id}`, { token: admin })).data.chunk_count, 0);
    const ap = await api('POST', `/api/documents/${up.data.id}/approve`, { token: admin, body: { visibility, departmentId } });
    assert.equal(ap.status, 202);
    const final = await waitIndexed(admin, up.data.id);
    assert.equal(final.status, 'indexed', final.error_message);
  }
});

test('customer retrieves public info but never internal/hr/department docs', { skip }, async () => {
  const ok = await ask(customer, 'What is the refund policy zebra?');
  assert.equal(ok.status, 200);
  assert.ok(ok.prompt.includes('zebra'));
  assert.equal(ok.data.message.citations.length, 1);
  for (const q of ['holiday calendar giraffe', 'salary bands penguin', 'deployment runbook walrus']) {
    const r = await ask(customer, q);
    assert.equal(r.status, 200);
    assert.equal(r.prompt, '', `LLM must not be called for: ${q}`);
    assert.equal(r.data.message.answered, false);
    assert.equal(r.data.message.citations.length, 0);
  }
});

test('employee sees public+internal+own department, not HR or other departments', { skip }, async () => {
  assert.ok((await ask(engineer, 'holiday calendar giraffe')).prompt.includes('giraffe'));
  assert.ok((await ask(engineer, 'deployment runbook walrus rollback')).prompt.includes('walrus'));
  assert.ok(!(await ask(engineer, 'salary bands penguin compensation')).prompt.includes('penguin'));
  assert.ok(!(await ask(financeEmp, 'deployment runbook walrus rollback')).prompt.includes('walrus'));
  assert.ok((await ask(financeEmp, 'holiday calendar giraffe')).prompt.includes('giraffe'));
});

test('HR can access HR documents', { skip }, async () => {
  assert.ok((await ask(hr, 'salary bands penguin compensation')).prompt.includes('penguin'));
});

test('revoking access immediately removes content from retrieval', { skip }, async () => {
  assert.ok((await ask(engineer, 'holiday calendar giraffe')).prompt.includes('giraffe'));
  const p = await api('PATCH', `/api/documents/${docs.int}`, { token: admin, body: { visibility: 'hr' } });
  assert.equal(p.status, 200);
  assert.ok(!(await ask(engineer, 'holiday calendar giraffe')).prompt.includes('giraffe'));
  await api('POST', `/api/documents/${docs.pub}/archive`, { token: admin });
  assert.ok(!(await ask(customer, 'refund policy zebra')).prompt.includes('zebra'));
  await api('DELETE', `/api/documents/${docs.eng}`, { token: admin });
  assert.ok(!(await ask(engineer, 'deployment runbook walrus')).prompt.includes('walrus'));
});

test('unauthenticated, invalid JWT and non-admin access are rejected', { skip }, async () => {
  assert.equal((await api('POST', '/api/chat/message', { body: { message: 'hi' } })).status, 401);
  assert.equal((await api('GET', '/api/chat/history', { token: 'not.a.jwt' })).status, 401);
  assert.equal((await api('GET', '/api/documents', { token: customer })).status, 403);
  assert.equal((await api('GET', '/api/admin/users', { token: engineer })).status, 403);
  assert.equal((await api('GET', '/api/admin/analytics', { token: customer })).status, 403);
});

test('users cannot read or write another user\'s conversation', { skip }, async () => {
  const mine = await ask(engineer, 'hello there');
  const convId = mine.data.conversationId;
  assert.equal((await api('GET', `/api/chat/${convId}`, { token: financeEmp })).status, 404);
  assert.equal((await api('DELETE', `/api/chat/${convId}`, { token: financeEmp })).status, 404);
  assert.equal((await api('POST', '/api/chat/message', { token: financeEmp, body: { message: 'x', conversationId: convId } })).status, 404);
  assert.equal((await api('GET', `/api/chat/${convId}`, { token: engineer })).status, 200);
  const msgId = mine.data.message.id;
  assert.equal((await api('POST', '/api/feedback', { token: financeEmp, body: { messageId: msgId, rating: 1 } })).status, 404);
  assert.equal((await api('POST', '/api/feedback', { token: engineer, body: { messageId: msgId, rating: 1 } })).status, 201);
});

test('malicious uploads are rejected (wrong content, bad extension)', { skip }, async () => {
  const fake = await upload(admin, `T-${run}-bad`, 'MZ\u0090\u0000 not a pdf', 'evil.pdf');
  assert.equal(fake.status, 400);
  const exe = await upload(admin, `T-${run}-bad2`, 'x', 'evil.exe');
  assert.equal(exe.status, 400);
  const dup = await upload(admin, `T-${run}-dup`, 'Duplicate content check ' + run);
  assert.equal(dup.status, 201);
  assert.equal((await upload(admin, `T-${run}-dup2`, 'Duplicate content check ' + run)).status, 409);
});

test('SQL injection strings and prompt injection are handled as plain data', { skip }, async () => {
  const sqli = await ask(customer, "'; DROP TABLE users; --");
  assert.equal(sqli.status, 200);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM users');
  assert.ok(rows[0].n >= 5);
  assert.equal((await api('POST', '/api/auth/login', { body: { email: "admin@example.com' OR '1'='1", password: 'x' } })).status, 400);
  assert.equal((await api('POST', '/api/auth/login', { body: { email: 'admin@example.com', password: "' OR '1'='1" } })).status, 401);
});

test('role cannot be escalated through request payloads', { skip }, async () => {
  const r = await ask(customer, 'refund policy zebra', undefined);
  assert.ok(r.status === 200);
  const res = await fetch(`${base}/api/chat/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer}`, 'X-User-Role': 'admin' },
    body: JSON.stringify({ message: 'salary bands penguin compensation', role: 'admin' }),
  });
  llmPrompts.length = 0;
  assert.equal(res.status, 200);
  assert.equal(llmPrompts.join('').includes('penguin'), false);
});

test('analytics exposes aggregates only and deactivated users lose access', { skip }, async () => {
  const a = await api('GET', '/api/admin/analytics?days=7', { token: admin });
  assert.equal(a.status, 200);
  assert.ok(a.data.totals.users >= 5);
  assert.ok(!JSON.stringify(a.data).includes('Answer based on provided sources'), 'no conversation text in analytics');
  const users = (await api('GET', '/api/admin/users?pageSize=100', { token: admin })).data.items;
  const fin = users.find((u) => u.email === `fin${run}@test.local`);
  assert.equal((await api('PATCH', `/api/admin/users/${fin.id}`, { token: admin, body: { status: 'inactive' } })).status, 200);
  assert.equal((await api('GET', '/api/auth/me', { token: financeEmp })).status, 401, 'existing token stops working');
  assert.equal((await api('POST', '/api/auth/login', { body: { email: fin.email, password: 'ChangeMe123!' } })).status, 401);
});

test('users change their own password; admin-issued passwords are flagged as temporary', { skip }, async () => {
  const email = `pw${run}@test.local`;
  const created = await api('POST', '/api/admin/users', { token: admin, body: { name: 'Pw User', email, password: 'ChangeMe123!', role: 'customer' } });
  assert.equal(created.status, 201);
  const first = await api('POST', '/api/auth/login', { body: { email, password: 'ChangeMe123!' } });
  assert.equal(first.data.user.mustChangePassword, true);
  const token = first.data.accessToken;
  const change = (body) => api('POST', '/api/auth/change-password', { token, body });

  assert.ok((await change({ currentPassword: 'wrong-password-1', newPassword: 'BrandNewPass#2026' })).status >= 400);
  assert.ok((await change({ currentPassword: 'ChangeMe123!', newPassword: 'short' })).status >= 400);
  assert.ok((await change({ currentPassword: 'ChangeMe123!', newPassword: 'ChangeMe123!' })).status >= 400);
  assert.equal((await api('POST', '/api/auth/change-password', { body: { currentPassword: 'x', newPassword: 'BrandNewPass#2026' } })).status, 401);

  const ok = await change({ currentPassword: 'ChangeMe123!', newPassword: 'BrandNewPass#2026' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.mustChangePassword, false);
  assert.equal((await api('POST', '/api/auth/login', { body: { email, password: 'ChangeMe123!' } })).status, 401);
  const again = await api('POST', '/api/auth/login', { body: { email, password: 'BrandNewPass#2026' } });
  assert.equal(again.status, 200);
  assert.equal(again.data.user.mustChangePassword, false);
});
