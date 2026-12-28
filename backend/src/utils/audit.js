import { query } from '../config/db.js';

/** Writes an audit entry. Never include document text or secrets in details. */
export async function audit(req, action, target = null, details = null) {
  try {
    await query('INSERT INTO audit_logs(user_id, action, target, details, ip) VALUES ($1,$2,$3,$4,$5)', [
      req?.user?.id ?? null,
      action,
      target,
      details ? JSON.stringify(details) : null,
      req?.ip ?? null,
    ]);
  } catch (e) {
    console.error('audit failed', e.message);
  }
}

export async function auditRaw(userId, action, target = null, details = null) {
  try {
    await query('INSERT INTO audit_logs(user_id, action, target, details) VALUES ($1,$2,$3,$4)', [
      userId,
      action,
      target,
      details ? JSON.stringify(details) : null,
    ]);
  } catch (e) {
    console.error('audit failed', e.message);
  }
}
