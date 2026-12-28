import { query } from '../../config/db.js';
import { env } from '../../config/env.js';
import { embedTexts, toVectorLiteral } from '../ai/providers.js';
import { buildAccessFilter } from './permissions.js';

/**
 * Retrieves authorised chunks only. The permission filter is part of the SQL WHERE clause,
 * so unauthorised chunks are never loaded into application memory, let alone sent to the LLM.
 */
export async function retrieve(user, question, { topK = env.rag.topK, threshold = env.rag.threshold } = {}) {
  const [qvec] = await embedTexts([question], 'query');
  const access = buildAccessFilter(user, 3);
  const sql = `
    SELECT c.id, c.document_id, c.chunk_index, c.chunk_text, c.metadata,
           d.title, d.file_name, d.version,
           1 - (c.embedding <=> $1::vector) AS score
      FROM document_chunks c
      JOIN documents d ON d.id = c.document_id
     WHERE d.processing_status = 'indexed'
       AND ${access.sql}
     ORDER BY c.embedding <=> $1::vector
     LIMIT $2`;
  const { rows } = await query(sql, [toVectorLiteral(qvec), topK * 2, ...access.params]);
  return selectChunks(rows, { topK, threshold });
}

/** Pure post-processing: threshold + dedupe + cap. Exported for unit tests. */
export function selectChunks(rows, { topK, threshold }) {
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (Number(r.score) < threshold) continue;
    const key = `${r.document_id}:${r.chunk_text.slice(0, 120)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= topK) break;
  }
  return out;
}
