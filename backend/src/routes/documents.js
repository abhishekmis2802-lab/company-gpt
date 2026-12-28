import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { uploadLimiter } from '../middleware/rateLimit.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { audit } from '../utils/audit.js';
import { detectType, checkFileSecurity } from '../services/ingestion/parsers.js';
import { enqueueIngestion } from '../services/ingestion/ingest.js';
import { VISIBILITIES } from '../services/rag/permissions.js';

const router = Router();
router.use(authenticate, requireRole('admin')); // document management is admin-only

await fs.mkdir(env.storageDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: env.storageDir,
    filename: (_req, _file, cb) => cb(null, crypto.randomUUID()), // never use the client-supplied name on disk
  }),
  limits: { fileSize: env.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => (detectType(file.originalname) ? cb(null, true) : cb(new HttpError(400, 'Unsupported file type. Allowed: PDF, DOCX, XLSX, TXT'))),
});

const id = z.object({ id: z.string().uuid() });
const visibility = z.enum(VISIBILITIES);
// Never return storage_path or extracted text.
const COLS = `d.id, d.title, d.file_name, d.file_type, d.visibility, d.department_id, dep.name AS department,
  d.version, d.processing_status AS status, d.error_message, d.created_at, d.updated_at, u.name AS uploaded_by,
  (SELECT count(*)::int FROM document_chunks c WHERE c.document_id = d.id) AS chunk_count`;
const FROM = 'documents d LEFT JOIN departments dep ON dep.id=d.department_id LEFT JOIN users u ON u.id=d.uploaded_by';

router.post(
  '/upload',
  uploadLimiter,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No file provided');
    const file = req.file;
    const discard = () => fs.unlink(file.path).catch(() => {});
    try {
      const type = detectType(file.originalname);
      const buf = await fs.readFile(file.path);
      const problem = checkFileSecurity(buf, type);
      if (problem) throw new HttpError(400, problem);
      const checksum = crypto.createHash('sha256').update(buf).digest('hex');
      const title = (req.body.title || path.parse(file.originalname).name).toString().slice(0, 200);
      const { rows } = await query(
        `INSERT INTO documents(title, file_name, file_type, storage_path, uploaded_by, checksum, processing_status)
         VALUES ($1,$2,$3,$4,$5,$6,'pending_approval') RETURNING id`,
        [title, file.originalname.slice(0, 255), type, file.path, req.user.id, checksum],
      );
      await audit(req, 'document.upload', rows[0].id, { file: file.originalname });
      res.status(201).json({ success: true, data: { id: rows[0].id, status: 'pending_approval' } });
    } catch (e) {
      await discard();
      if (e.code === '23505') throw new HttpError(409, 'This exact file has already been uploaded');
      throw e;
    }
  }),
);

router.get(
  '/',
  validate({ query: z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25), status: z.string().optional() }) }),
  asyncHandler(async (req, res) => {
    const { page, pageSize, status } = req.query;
    const where = status ? 'WHERE d.processing_status = $3' : '';
    const params = status ? [pageSize, (page - 1) * pageSize, status] : [pageSize, (page - 1) * pageSize];
    const { rows } = await query(`SELECT ${COLS} FROM ${FROM} ${where} ORDER BY d.created_at DESC LIMIT $1 OFFSET $2`, params);
    const { rows: c } = await query(`SELECT count(*)::int AS n FROM documents d ${where.replace('$3', '$1')}`, status ? [status] : []);
    res.json({ success: true, data: { items: rows, page, pageSize, total: c[0].n } });
  }),
);

router.get(
  '/:id',
  validate({ params: id }),
  asyncHandler(async (req, res) => {
    const { rows } = await query(`SELECT ${COLS} FROM ${FROM} WHERE d.id=$1`, [req.params.id]);
    if (!rows[0]) throw new HttpError(404, 'Document not found');
    res.json({ success: true, data: rows[0] });
  }),
);

// Assign access, approve and start indexing. Documents are never indexed before this step.
router.post(
  '/:id/approve',
  validate({ params: id, body: z.object({ visibility, departmentId: z.number().int().positive().nullable().optional() }) }),
  asyncHandler(async (req, res) => {
    const { visibility: vis, departmentId } = req.body;
    if (vis === 'department' && !departmentId) throw new HttpError(400, 'departmentId is required for department visibility');
    const { rowCount } = await query(
      `UPDATE documents SET visibility=$2, department_id=$3, processing_status='processing', updated_at=now()
        WHERE id=$1 AND processing_status IN ('pending_approval','uploaded','failed','archived')`,
      [req.params.id, vis, departmentId ?? null],
    );
    if (!rowCount) throw new HttpError(409, 'Document cannot be approved in its current state');
    await audit(req, 'document.approve', req.params.id, { visibility: vis, departmentId });
    enqueueIngestion(req.params.id, req.user.id);
    res.status(202).json({ success: true, data: { status: 'processing' } });
  }),
);

// Update metadata. Changing access immediately updates indexed chunks (revocation takes effect at once).
router.patch(
  '/:id',
  validate({
    params: id,
    body: z.object({ title: z.string().trim().min(1).max(200).optional(), visibility: visibility.optional(), departmentId: z.number().int().positive().nullable().optional() }),
  }),
  asyncHandler(async (req, res) => {
    await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM documents WHERE id=$1 FOR UPDATE', [req.params.id]);
      const doc = rows[0];
      if (!doc) throw new HttpError(404, 'Document not found');
      const vis = req.body.visibility ?? doc.visibility;
      const dept = req.body.departmentId !== undefined ? req.body.departmentId : doc.department_id;
      if (vis === 'department' && !dept) throw new HttpError(400, 'departmentId is required for department visibility');
      await client.query('UPDATE documents SET title=$2, visibility=$3, department_id=$4, updated_at=now() WHERE id=$1', [
        doc.id, req.body.title ?? doc.title, vis, dept,
      ]);
      if (vis) await client.query('UPDATE document_chunks SET access_scope=$2, department_id=$3 WHERE document_id=$1', [doc.id, vis, dept]);
    });
    await audit(req, 'document.update', req.params.id, req.body);
    res.json({ success: true, data: null });
  }),
);

router.post(
  '/:id/reindex',
  validate({ params: id }),
  asyncHandler(async (req, res) => {
    const { rows } = await query('SELECT visibility, processing_status FROM documents WHERE id=$1', [req.params.id]);
    if (!rows[0]) throw new HttpError(404, 'Document not found');
    if (!rows[0].visibility) throw new HttpError(409, 'Assign access and approve the document first');
    if (rows[0].processing_status === 'processing') throw new HttpError(409, 'Already processing');
    await query("UPDATE documents SET processing_status='processing', version=version+1, updated_at=now() WHERE id=$1", [req.params.id]);
    await audit(req, 'document.reindex', req.params.id);
    enqueueIngestion(req.params.id, req.user.id);
    res.status(202).json({ success: true, data: { status: 'processing' } });
  }),
);

// Archive/reject: removes all chunks so the content can no longer be retrieved.
router.post(
  '/:id/archive',
  validate({ params: id }),
  asyncHandler(async (req, res) => {
    await withTransaction(async (client) => {
      await client.query('DELETE FROM document_chunks WHERE document_id=$1', [req.params.id]);
      await client.query("UPDATE documents SET processing_status='archived', updated_at=now() WHERE id=$1", [req.params.id]);
    });
    await audit(req, 'document.archive', req.params.id);
    res.json({ success: true, data: null });
  }),
);

router.delete(
  '/:id',
  validate({ params: id }),
  asyncHandler(async (req, res) => {
    const { rows } = await query('DELETE FROM documents WHERE id=$1 RETURNING storage_path', [req.params.id]); // chunks cascade
    if (!rows[0]) throw new HttpError(404, 'Document not found');
    await fs.unlink(rows[0].storage_path).catch(() => {});
    await audit(req, 'document.delete', req.params.id);
    res.json({ success: true, data: null });
  }),
);

export default router;
