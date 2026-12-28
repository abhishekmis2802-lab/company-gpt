import { HttpError } from '../utils/httpError.js';

/** validate({ body, query, params }) with zod schemas. Replaces req parts with parsed values. */
export const validate = (schemas) => (req, _res, next) => {
  try {
    for (const part of ['body', 'query', 'params']) {
      if (schemas[part]) {
        const r = schemas[part].safeParse(req[part]);
        if (!r.success) {
          const msg = r.error.issues.map((i) => `${i.path.join('.') || part}: ${i.message}`).join('; ');
          throw new HttpError(400, msg, 'VALIDATION');
        }
        req[part] = r.data;
      }
    }
    next();
  } catch (e) {
    next(e);
  }
};
