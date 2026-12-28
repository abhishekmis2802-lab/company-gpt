import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAccessFilter } from '../../src/services/rag/permissions.js';

const user = (role, department_id = null, extraDepartments = []) => ({ role, department_id, extraDepartments });

test('customer can only see public', () => {
  const f = buildAccessFilter(user('customer', 2));
  assert.deepEqual(f.params, [['public']]);
  assert.ok(!f.sql.includes('department'), 'customers never get department clause');
});

test('employee sees public+internal and own department only', () => {
  const f = buildAccessFilter(user('employee', 2), 3);
  assert.deepEqual(f.params[0], ['public', 'internal']);
  assert.deepEqual(f.params[1], [2]);
  assert.match(f.sql, /\$3/);
  assert.match(f.sql, /\$4/);
});

test('employee never receives hr or admin scope', () => {
  const f = buildAccessFilter(user('employee', 2));
  assert.ok(!f.params[0].includes('hr'));
  assert.ok(!f.params[0].includes('admin'));
});

test('hr gets hr scope', () => {
  assert.ok(buildAccessFilter(user('hr', 1)).params[0].includes('hr'));
});

test('manager does not get hr scope', () => {
  assert.ok(!buildAccessFilter(user('manager', 1)).params[0].includes('hr'));
});

test('admin sees everything', () => {
  assert.equal(buildAccessFilter(user('admin')).sql, 'TRUE');
});

test('employee without department gets no department clause', () => {
  const f = buildAccessFilter(user('employee', null));
  assert.equal(f.params.length, 1);
});

test('extra department grants are included and deduplicated', () => {
  const f = buildAccessFilter(user('employee', 2, [2, 5]));
  assert.deepEqual(f.params[1].sort(), [2, 5]);
});

test('unknown role falls back to public only', () => {
  assert.deepEqual(buildAccessFilter(user('stranger', 1)).params, [['public']]);
});
