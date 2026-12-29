import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { chatLimiter } from '../middleware/rateLimit.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { audit } from '../utils/audit.js';
import { retrieve } from '../services/rag/retrieval.js';
import { answerWithContext, buildCitations, NO_INFO_MESSAGE } from '../services/rag/generate.js';

const router = Router();
router.use(authenticate);

const uuid = z.string().uuid();

async function ownedConversation(id, userId) {
  const { rows } = await query('SELECT id, title FROM conversations WHERE id=$1 AND user_id=$2', [id, userId]);
  if (!rows[0]) throw new HttpError(404, 'Conversation not found');
  return rows[0];
}

// Full flow: auth -> permission-filtered retrieval -> generation -> citations -> storage
router.post(
  '/message',
  chatLimiter,
  validate({ body: z.object({ message: z.string().trim().min(1).max(2000), conversationId: uuid.optional() }) }),
  asyncHandler(async (req, res) => {
    const { message } = req.body;
    const started = Date.now();

    let conversationId = req.body.conversationId;
    if (conversationId) await ownedConversation(conversationId, req.user.id);
    else {
      const { rows } = await query('INSERT INTO conversations(user_id, title) VALUES ($1,$2) RETURNING id', [req.user.id, message.slice(0, 60)]);
      conversationId = rows[0].id;
    }

    // Limited history from THIS conversation only (which the user owns).
    const { rows: hist } = await query(
      'SELECT sender, message_text FROM messages WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT $2',
      [conversationId, env.rag.historyMessages],
    );
    const history = hist.reverse().map((m) => ({ role: m.sender === 'user' ? 'user' : 'assistant', content: m.message_text }));

    await query("INSERT INTO messages(conversation_id, sender, message_text) VALUES ($1,'user',$2)", [conversationId, message]);

    let text;
    let citations = [];
    let answered = false;
    let usage = { inputTokens: null, outputTokens: null };
    try {
      const chunks = await retrieve(req.user, message);
      if (!chunks.length) {
        text = NO_INFO_MESSAGE;
      } else {
        const result = await answerWithContext({ question: message, chunks, history });
        text = result.text.trim() || NO_INFO_MESSAGE;
        usage = result;
        answered = !/couldn't find verified information/i.test(text);
        if (answered) citations = buildCitations(chunks);
      }
    } catch (err) {
      console.error(`[chat] failed (${err.status ?? err.code ?? 'error'}): ${String(err.message).slice(0, 300)}`);
      await audit(req, 'chat.error', conversationId, { message: String(err.message).slice(0, 200), status: err.status });
      throw new HttpError(503, 'The AI service is busy or unavailable right now. Please try again in a moment.');
    }

    const latency = Date.now() - started;
    const { rows } = await query(
      `INSERT INTO messages(conversation_id, sender, message_text, answered, input_tokens, output_tokens, latency_ms)
       VALUES ($1,'assistant',$2,$3,$4,$5,$6) RETURNING id, created_at`,
      [conversationId, text, answered, usage.inputTokens, usage.outputTokens, latency],
    );
    const messageId = rows[0].id;
    for (const c of citations) {
      await query('INSERT INTO citations(message_id, document_id, title, file_name, page_number, score) VALUES ($1,$2,$3,$4,$5,$6)', [
        messageId, c.documentId, c.title, c.fileName, c.page, c.score,
      ]);
    }
    await query('UPDATE conversations SET updated_at = now() WHERE id = $1', [conversationId]);

    res.json({
      success: true,
      data: { conversationId, message: { id: messageId, sender: 'assistant', text, answered, citations, createdAt: rows[0].created_at } },
    });
  }),
);

router.get(
  '/history',
  validate({ query: z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(30) }) }),
  asyncHandler(async (req, res) => {
    const { page, pageSize } = req.query;
    const { rows } = await query(
      'SELECT id, title, created_at, updated_at FROM conversations WHERE user_id=$1 ORDER BY updated_at DESC LIMIT $2 OFFSET $3',
      [req.user.id, pageSize, (page - 1) * pageSize],
    );
    const { rows: c } = await query('SELECT count(*)::int AS n FROM conversations WHERE user_id=$1', [req.user.id]);
    res.json({ success: true, data: { items: rows, page, pageSize, total: c[0].n } });
  }),
);

router.get(
  '/:id',
  validate({ params: z.object({ id: uuid }) }),
  asyncHandler(async (req, res) => {
    const conv = await ownedConversation(req.params.id, req.user.id);
    const { rows } = await query(
      `SELECT m.id, m.sender, m.message_text AS text, m.answered, m.created_at AS "createdAt",
              COALESCE(json_agg(json_build_object('documentId', c.document_id, 'title', c.title, 'fileName', c.file_name, 'page', c.page_number, 'score', c.score))
                       FILTER (WHERE c.id IS NOT NULL), '[]') AS citations,
              (SELECT rating FROM feedback f WHERE f.message_id = m.id AND f.user_id = $2) AS feedback
         FROM messages m LEFT JOIN citations c ON c.message_id = m.id
        WHERE m.conversation_id = $1 GROUP BY m.id ORDER BY m.created_at`,
      [conv.id, req.user.id],
    );
    res.json({ success: true, data: { id: conv.id, title: conv.title, messages: rows } });
  }),
);

router.delete(
  '/:id',
  validate({ params: z.object({ id: uuid }) }),
  asyncHandler(async (req, res) => {
    await ownedConversation(req.params.id, req.user.id);
    await query('DELETE FROM conversations WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
    res.json({ success: true, data: null });
  }),
);

export default router;
