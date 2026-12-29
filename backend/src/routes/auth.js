import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { authenticate, signAccessToken } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { loginLimiter } from '../middleware/rateLimit.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { auditRaw } from '../utils/audit.js';

const router = Router();
const COOKIE = 'cgpt_refresh';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
// Dummy hash so unknown emails take the same time as wrong passwords (prevents user enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const cookieOpts = () => ({
  httpOnly: true,
  secure: env.nodeEnv === 'production',
  sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
  path: '/api/auth',
  maxAge: env.refreshDays * 86400_000,
});

// CSRF defence for cookie-based endpoints: a custom header forces a CORS preflight for cross-site callers.
const requireXhr = (req, _res, next) =>
  req.headers['x-requested-with'] === 'XMLHttpRequest' ? next() : next(new HttpError(403, 'Missing X-Requested-With header'));

async function issueSession(res, userId) {
  const raw = crypto.randomBytes(48).toString('hex');
  await query("INSERT INTO refresh_tokens(user_id, token_hash, expires_at) VALUES ($1,$2, now() + ($3 || ' days')::interval)", [
    userId,
    sha256(raw),
    String(env.refreshDays),
  ]);
  res.cookie(COOKIE, raw, cookieOpts());
  return signAccessToken(userId);
}

const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  department: u.department ?? null,
  mustChangePassword: Boolean(u.must_change_password),
});

router.post(
  '/login',
  loginLimiter,
  validate({ body: z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }) }),
  asyncHandler(async (req, res) => {
    const email = req.body.email.toLowerCase();
    const { rows } = await query(
      `SELECT u.*, r.name AS role, d.name AS department FROM users u JOIN roles r ON r.id=u.role_id
         LEFT JOIN departments d ON d.id=u.department_id WHERE u.email=$1`,
      [email],
    );
    const user = rows[0];
    const ok = await bcrypt.compare(req.body.password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok || user.status !== 'active') {
      await auditRaw(user?.id ?? null, 'auth.login_failed', email);
      throw new HttpError(401, 'Invalid email or password');
    }
    const accessToken = await issueSession(res, user.id);
    await auditRaw(user.id, 'auth.login');
    res.json({ success: true, data: { accessToken, user: publicUser(user) } });
  }),
);

router.post(
  '/refresh',
  requireXhr,
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[COOKIE];
    if (!raw) throw new HttpError(401, 'No session');
    const { rows } = await query(
      `UPDATE refresh_tokens SET revoked = TRUE
        WHERE token_hash = $1 AND revoked = FALSE AND expires_at > now() RETURNING user_id`,
      [sha256(raw)],
    );
    if (!rows[0]) throw new HttpError(401, 'Session expired');
    const { rows: ur } = await query(
      `SELECT u.id, u.name, u.email, u.status, u.must_change_password, r.name AS role, d.name AS department FROM users u
         JOIN roles r ON r.id=u.role_id LEFT JOIN departments d ON d.id=u.department_id WHERE u.id=$1`,
      [rows[0].user_id],
    );
    const user = ur[0];
    if (!user || user.status !== 'active') throw new HttpError(401, 'Account unavailable');
    const accessToken = await issueSession(res, user.id); // rotation
    res.json({ success: true, data: { accessToken, user: publicUser(user) } });
  }),
);

router.post(
  '/logout',
  requireXhr,
  asyncHandler(async (req, res) => {
    const raw = req.cookies?.[COOKIE];
    if (raw) await query('UPDATE refresh_tokens SET revoked = TRUE WHERE token_hash = $1', [sha256(raw)]);
    res.clearCookie(COOKIE, { ...cookieOpts(), maxAge: undefined });
    res.json({ success: true, data: null });
  }),
);

// A signed-in user replaces their own password (also used to replace an administrator-issued temporary one).
router.post(
  '/change-password',
  authenticate,
  loginLimiter,
  validate({
    body: z.object({
      currentPassword: z.string().min(1).max(200),
      newPassword: z.string().min(10, 'New password must be at least 10 characters').max(200),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const { rows } = await query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
    const ok = await bcrypt.compare(currentPassword, rows[0]?.password_hash ?? DUMMY_HASH);
    if (!ok) {
      await auditRaw(req.user.id, 'auth.password_change_failed');
      throw new HttpError(400, 'Current password is incorrect');
    }
    if (newPassword === currentPassword) throw new HttpError(400, 'New password must be different from the current one');
    await query('UPDATE users SET password_hash=$2, must_change_password=FALSE WHERE id=$1', [req.user.id, await bcrypt.hash(newPassword, 12)]);
    // Sign out every other session, then keep this one signed in with a fresh token.
    await query('UPDATE refresh_tokens SET revoked=TRUE WHERE user_id=$1', [req.user.id]);
    const accessToken = await issueSession(res, req.user.id);
    await auditRaw(req.user.id, 'auth.password_changed');
    res.json({ success: true, data: { accessToken, user: publicUser({ ...req.user, must_change_password: false }) } });
  }),
);

router.get('/me', authenticate, (req, res) => res.json({ success: true, data: { user: publicUser(req.user) } }));

router.get(
  '/config',
  asyncHandler(async (_req, res) => {
    const { rows } = await query("SELECT value FROM app_settings WHERE key='allow_registration'");
    res.json({ success: true, data: { allowRegistration: rows[0]?.value === 'true' } });
  }),
);

// Self-registration (customers only) when enabled by an administrator.
router.post(
  '/register',
  loginLimiter,
  validate({
    body: z.object({
      name: z.string().trim().min(1).max(100),
      email: z.string().email().max(200),
      password: z.string().min(10).max(200),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { rows: s } = await query("SELECT value FROM app_settings WHERE key='allow_registration'");
    if (s[0]?.value !== 'true') throw new HttpError(403, 'Registration is disabled');
    const hash = await bcrypt.hash(req.body.password, 12);
    const { rows } = await query(
      "INSERT INTO users(name,email,password_hash,role_id) VALUES ($1,$2,$3,(SELECT id FROM roles WHERE name='customer')) RETURNING id",
      [req.body.name, req.body.email.toLowerCase(), hash],
    );
    await auditRaw(rows[0].id, 'auth.register');
    res.status(201).json({ success: true, data: { id: rows[0].id } });
  }),
);

export default router;
