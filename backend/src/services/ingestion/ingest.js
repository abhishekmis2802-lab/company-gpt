import fs from 'node:fs/promises';
import { query, withTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { embedTexts, toVectorLiteral } from '../ai/providers.js';
import { chunkPages } from './chunker.js';
import { extractPages } from './parsers.js';
import { auditRaw } from '../../utils/audit.js';

// Simple in-process sequential queue: keeps within free-tier rate limits.
const queue = [];
let running = false;

export function enqueueIngestion(documentId, userId = null) {
  queue.push({ documentId, userId });
  setImmediate(drain);
}

async function drain() {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      await ingestDocument(job.documentId, job.userId);
    } catch (e) {
      console.error('ingestion crashed', e);
    }
  }
  running = false;
}

async function setStage(jobId, stage) {
  await query('UPDATE ingestion_jobs SET stage = $2 WHERE id = $1', [jobId, stage]);
}

export async function ingestDocument(documentId, userId = null) {
  const { rows: jr } = await query(
    "INSERT INTO ingestion_jobs(document_id, status, stage, started_at) VALUES ($1,'running','starting',now()) RETURNING id",
    [documentId],
  );
  const jobId = jr[0].id;
  try {
    const { rows } = await query('SELECT * FROM documents WHERE id = $1', [documentId]);
    const doc = rows[0];
    if (!doc) throw new Error('Document not found');
    // Hard rule: never index until permissions are assigned.
    if (!doc.visibility) throw new Error('Access level must be assigned before indexing');
    if (doc.visibility === 'department' && !doc.department_id) throw new Error('Department-level documents need a department');

    await query("UPDATE documents SET processing_status='processing', error_message=NULL, updated_at=now() WHERE id=$1", [documentId]);

    await setStage(jobId, 'extracting');
    const buffer = await fs.readFile(doc.storage_path);
    const pages = await extractPages(buffer, doc.file_type);
    await setStage(jobId, 'chunking');
    const chunks = chunkPages(pages, { chunkTokens: env.rag.chunkTokens, overlapTokens: env.rag.overlapTokens });
    if (!chunks.length) throw new Error('No extractable text found in document');

    await setStage(jobId, `embedding ${chunks.length} chunks`);
    const vectors = await embedTexts(chunks.map((c) => c.text), 'document');

    await setStage(jobId, 'storing');
    await withTransaction(async (client) => {
      await client.query('DELETE FROM document_chunks WHERE document_id = $1', [documentId]);
      for (let i = 0; i < chunks.length; i++) {
        await client.query(
          `INSERT INTO document_chunks(document_id, chunk_index, chunk_text, embedding, embedding_model, embedding_dims, metadata, access_scope, department_id)
           VALUES ($1,$2,$3,$4::vector,$5,$6,$7,$8,$9)`,
          [
            documentId,
            i,
            chunks[i].text,
            toVectorLiteral(vectors[i]),
            env.embed.model,
            env.embed.dims,
            JSON.stringify({
              page: chunks[i].page,
              title: doc.title,
              file_name: doc.file_name,
              version: doc.version,
              uploaded_at: doc.created_at,
            }),
            doc.visibility,
            doc.department_id,
          ],
        );
      }
      await client.query("UPDATE documents SET processing_status='indexed', updated_at=now() WHERE id=$1", [documentId]);
    });
    await query("UPDATE ingestion_jobs SET status='completed', stage='done', chunks=$2, finished_at=now() WHERE id=$1", [jobId, chunks.length]);
    await auditRaw(userId, 'document.indexed', documentId, { chunks: chunks.length });
  } catch (err) {
    const msg = String(err.message || err).slice(0, 500);
    await query("UPDATE documents SET processing_status='failed', error_message=$2, updated_at=now() WHERE id=$1", [documentId, msg]);
    await query("UPDATE ingestion_jobs SET status='failed', error=$2, finished_at=now() WHERE id=$1", [jobId, msg]);
    await auditRaw(userId, 'document.index_failed', documentId, { error: msg });
  }
}
