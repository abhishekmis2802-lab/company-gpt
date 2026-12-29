import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../config/db.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';

/**
 * Verifies the access token, then loads the user's CURRENT role/department/status from the DB.
 * Role information inside the token or sent by the frontend is never trusted for authorisation.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Authentication required');
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'Invalid or expired token');
  }
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.status, u.must_change_password, u.department_id, r.name AS role, d.name AS department
       FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN departments d ON d.id = u.department_id
      WHERE u.id = $1`,
    [payload.sub],
  );
  const user = rows[0];
  if (!user || user.status !== 'active') throw new HttpError(401, 'Account unavailable');
  const extra = await query('SELECT department_id FROM user_permissions WHERE user_id = $1', [user.id]);
  user.extraDepartments = extra.rows.map((r) => r.department_id);
  req.user = user;
  next();
});

export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return next(new HttpError(403, 'Forbidden'));
    next();
  };

export function signAccessToken(userId) {
  return jwt.sign({ sub: userId }, env.jwtSecret, { algorithm: 'HS256', expiresIn: env.accessTtl });
}
