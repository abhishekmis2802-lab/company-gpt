/**
 * Access rules (enforced in SQL, before any text reaches the LLM):
 *
 *   customer : public
 *   employee : public, internal, department(own dept + granted depts)
 *   manager  : same as employee
 *   hr       : employee scope + hr
 *   admin    : everything
 *
 * Returns a parameterised SQL fragment against document_chunks aliased as `c`.
 * `startIndex` is the next free $n placeholder number.
 */
export function buildAccessFilter(user, startIndex = 1) {
  const role = user.role;
  const depts = [...new Set([user.department_id, ...(user.extraDepartments || [])].filter((d) => d != null))];

  if (role === 'admin') return { sql: 'TRUE', params: [] };

  const scopes = ['public'];
  if (role === 'employee' || role === 'manager' || role === 'hr') scopes.push('internal');
  if (role === 'hr') scopes.push('hr');

  const params = [scopes];
  let sql = `(c.access_scope = ANY($${startIndex}::text[])`;
  if (['employee', 'manager', 'hr'].includes(role) && depts.length) {
    params.push(depts);
    sql += ` OR (c.access_scope = 'department' AND c.department_id = ANY($${startIndex + 1}::int[]))`;
  }
  sql += ')';
  return { sql, params };
}

export const VISIBILITIES = ['public', 'internal', 'department', 'hr', 'admin'];
