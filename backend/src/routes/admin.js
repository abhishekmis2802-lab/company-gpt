import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../config/db.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { audit } from '../utils/audit.js';

const router = Router();
router.use(authenticate, requireRole('admin'));

const ROLES = ['customer', 'employee', 'manager', 'hr', 'admin'];
const paging = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });

router.get('/departments', asyncHandler(async (_req, res) => {
  const { rows } = await query('SELECT id, name FROM departments ORDER BY name');
  res.json({ success: true, data: rows });
}));

router.get(
  '/users',
  validate({ query: paging }),
  asyncHandler(async (req, res) => {
    const { page, pageSize } = req.query;
    const { rows } = await query(
      `SELECT u.id, u.name, u.email, u.status, u.created_at, r.name AS role, u.department_id, d.name AS department
         FROM users u JOIN roles r ON r.id=u.role_id LEFT JOIN departments d ON d.id=u.department_id
        ORDER BY u.created_at DESC LIMIT $1 OFFSET $2`,
      [pageSize, (page - 1) * pageSize],
    );
    const { rows: c } = await query('SELECT count(*)::int AS n FROM users');
    res.json({ success: true, data: { items: rows, page, pageSize, total: c[0].n } });
  }),
);

router.post(
  '/users',
  validate({
    body: z.object({
      name: z.string().trim().min(1).max(100),
      email: z.string().email().max(200),
      password: z.string().min(10).max(200),
      role: z.enum(ROLES),
      departmentId: z.number().int().positive().nullable().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const hash = await bcrypt.hash(b.password, 12);
    const { rows } = await query(
      'INSERT INTO users(name,email,password_hash,role_id,department_id,must_change_password) VALUES ($1,$2,$3,(SELECT id FROM roles WHERE name=$4),$5,TRUE) RETURNING id',
      [b.name, b.email.toLowerCase(), hash, b.role, b.departmentId ?? null],
    );
    await audit(req, 'user.create', rows[0].id, { role: b.role });
    res.status(201).json({ success: true, data: { id: rows[0].id } });
  }),
);

router.patch(
  '/users/:id',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      name: z.string().trim().min(1).max(100).optional(),
      role: z.enum(ROLES).optional(),
      departmentId: z.number().int().positive().nullable().optional(),
      status: z.enum(['active', 'inactive']).optional(),
      password: z.string().min(10).max(200).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const b = req.body;
    if (req.params.id === req.user.id && (b.status === 'inactive' || (b.role && b.role !== 'admin')))
      throw new HttpError(400, 'You cannot deactivate or demote your own account');
    const { rows } = await query('SELECT id FROM users WHERE id=$1', [req.params.id]);
    if (!rows[0]) throw new HttpError(404, 'User not found');

    if (b.name) await query('UPDATE users SET name=$2 WHERE id=$1', [req.params.id, b.name]);
    if (b.role) await query('UPDATE users SET role_id=(SELECT id FROM roles WHERE name=$2) WHERE id=$1', [req.params.id, b.role]);
    if (b.departmentId !== undefined) await query('UPDATE users SET department_id=$2 WHERE id=$1', [req.params.id, b.departmentId]);
    // A password set by an administrator is temporary: the user must choose their own at next sign-in.
    if (b.password) {
      await query('UPDATE users SET password_hash=$2, must_change_password=$3 WHERE id=$1', [
        req.params.id,
        await bcrypt.hash(b.password, 12),
        req.params.id !== req.user.id,
      ]);
    }
    if (b.status) await query('UPDATE users SET status=$2 WHERE id=$1', [req.params.id, b.status]);
    // Deactivation or credential/role change invalidates existing sessions.
    if (b.status === 'inactive' || b.password || b.role) await query('UPDATE refresh_tokens SET revoked=TRUE WHERE user_id=$1', [req.params.id]);
    await audit(req, 'user.update', req.params.id, { ...b, password: b.password ? '[changed]' : undefined });
    res.json({ success: true, data: null });
  }),
);

// Aggregate-only analytics from recorded data. Private conversation text is never exposed here.
router.get(
  '/analytics',
  validate({ query: z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }) }),
  asyncHandler(async (req, res) => {
    const { days } = req.query;
    const since = `now() - ($1 || ' days')::interval`;
    const [totals, daily, byDept, byRole, quality, feedback, errors, unanswered, active] = await Promise.all([
      query(`SELECT (SELECT count(*)::int FROM users) AS users,
                    (SELECT count(*)::int FROM documents) AS documents,
                    (SELECT count(*)::int FROM documents WHERE processing_status='indexed') AS indexed_documents,
                    (SELECT count(*)::int FROM conversations) AS conversations`),
      query(
        `SELECT to_char(date_trunc('day', m.created_at), 'YYYY-MM-DD') AS day,
                count(*) FILTER (WHERE m.sender='user')::int AS questions,
                count(DISTINCT c.user_id)::int AS active_users,
                COALESCE(sum(m.input_tokens),0)::int AS input_tokens,
                COALESCE(sum(m.output_tokens),0)::int AS output_tokens
           FROM messages m JOIN conversations c ON c.id=m.conversation_id
          WHERE m.created_at > ${since} GROUP BY 1 ORDER BY 1`,
        [String(days)],
      ),
      query(
        `SELECT COALESCE(d.name,'No department') AS department, count(*)::int AS questions
           FROM messages m JOIN conversations c ON c.id=m.conversation_id JOIN users u ON u.id=c.user_id
           LEFT JOIN departments d ON d.id=u.department_id
          WHERE m.sender='user' AND m.created_at > ${since} GROUP BY 1 ORDER BY 2 DESC`,
        [String(days)],
      ),
      query(
        `SELECT r.name AS role, count(*)::int AS questions
           FROM messages m JOIN conversations c ON c.id=m.conversation_id JOIN users u ON u.id=c.user_id JOIN roles r ON r.id=u.role_id
          WHERE m.sender='user' AND m.created_at > ${since} GROUP BY 1 ORDER BY 2 DESC`,
        [String(days)],
      ),
      query(`SELECT COALESCE(round(avg(latency_ms)),0)::int AS avg_latency_ms,
                    COALESCE(sum(input_tokens),0)::int AS input_tokens, COALESCE(sum(output_tokens),0)::int AS output_tokens
               FROM messages WHERE sender='assistant' AND created_at > ${since}`, [String(days)]),
      query(`SELECT count(*) FILTER (WHERE rating=1)::int AS helpful, count(*) FILTER (WHERE rating=-1)::int AS unhelpful
               FROM feedback WHERE created_at > ${since}`, [String(days)]),
      query(`SELECT count(*)::int AS n FROM audit_logs WHERE action='chat.error' AND created_at > ${since}`, [String(days)]),
      query(`SELECT count(*)::int AS n FROM messages WHERE sender='assistant' AND answered=false AND created_at > ${since}`, [String(days)]),
      query(`SELECT (SELECT count(DISTINCT c.user_id)::int FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.sender='user' AND m.created_at > now() - interval '1 day') AS dau,
                    (SELECT count(DISTINCT c.user_id)::int FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.sender='user' AND m.created_at > now() - interval '30 days') AS mau`),
    ]);
    res.json({
      success: true,
      data: {
        days,
        totals: totals.rows[0],
        active: active.rows[0],
        daily: daily.rows,
        questionsByDepartment: byDept.rows,
        questionsByRole: byRole.rows,
        usage: quality.rows[0],
        feedback: feedback.rows[0],
        apiErrors: errors.rows[0].n,
        unansweredQuestions: unanswered.rows[0].n,
      },
    });
  }),
);

router.get(
  '/ingestion-jobs',
  validate({ query: paging }),
  asyncHandler(async (req, res) => {
    const { page, pageSize } = req.query;
    const { rows } = await query(
      `SELECT j.id, j.status, j.stage, j.chunks, j.error, j.created_at, j.finished_at, d.title AS document_title, j.document_id
         FROM ingestion_jobs j LEFT JOIN documents d ON d.id=j.document_id ORDER BY j.created_at DESC LIMIT $1 OFFSET $2`,
      [pageSize, (page - 1) * pageSize],
    );
    res.json({ success: true, data: { items: rows, page, pageSize } });
  }),
);

router.get(
  '/audit-logs',
  validate({ query: paging }),
  asyncHandler(async (req, res) => {
    const { page, pageSize } = req.query;
    const { rows } = await query(
      `SELECT a.id, a.action, a.target, a.details, a.created_at, u.email AS user_email
         FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT $1 OFFSET $2`,
      [pageSize, (page - 1) * pageSize],
    );
    res.json({ success: true, data: { items: rows, page, pageSize } });
  }),
);

router.get('/settings', asyncHandler(async (_req, res) => {
  const { rows } = await query('SELECT key, value FROM app_settings');
  res.json({ success: true, data: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
}));

router.put(
  '/settings',
  validate({ body: z.object({ allow_registration: z.enum(['true', 'false']) }) }),
  asyncHandler(async (req, res) => {
    await query("UPDATE app_settings SET value=$1 WHERE key='allow_registration'", [req.body.allow_registration]);
    await audit(req, 'settings.update', 'allow_registration', req.body);
    res.json({ success: true, data: null });
  }),
);

export default router;
