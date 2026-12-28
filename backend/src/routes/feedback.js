import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';

const router = Router();
router.use(authenticate);

router.post(
  '/',
  validate({
    body: z.object({ messageId: z.string().uuid(), rating: z.union([z.literal(1), z.literal(-1)]), comment: z.string().max(1000).optional() }),
  }),
  asyncHandler(async (req, res) => {
    const { messageId, rating, comment } = req.body;
    // Only the owner of the conversation may rate an assistant message.
    const { rows } = await query(
      `SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE m.id=$1 AND c.user_id=$2 AND m.sender='assistant'`,
      [messageId, req.user.id],
    );
    if (!rows[0]) throw new HttpError(404, 'Message not found');
    await query(
      `INSERT INTO feedback(message_id, user_id, rating, comment) VALUES ($1,$2,$3,$4)
       ON CONFLICT (message_id, user_id) DO UPDATE SET rating=EXCLUDED.rating, comment=EXCLUDED.comment`,
      [messageId, req.user.id, rating, comment ?? null],
    );
    res.status(201).json({ success: true, data: null });
  }),
);

export default router;
