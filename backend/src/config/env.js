import 'dotenv/config';
import path from 'node:path';

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

export const env = {
  port: num(process.env.PORT, 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
  storageDir: path.resolve(process.env.STORAGE_DIR || './storage'),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  accessTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshDays: num(process.env.REFRESH_TOKEN_DAYS, 7),
  llm: {
    provider: process.env.LLM_PROVIDER || 'gemini',
    model: process.env.LLM_MODEL || 'gemini-3.1-flash-lite',
    temperature: num(process.env.LLM_TEMPERATURE, 0.2),
    maxOutputTokens: num(process.env.LLM_MAX_OUTPUT_TOKENS, 1024),
    timeoutMs: num(process.env.LLM_TIMEOUT_MS, 45000),
  },
  embed: {
    provider: process.env.EMBED_PROVIDER || 'gemini',
    model: process.env.EMBED_MODEL || 'gemini-embedding-001',
    dims: num(process.env.EMBED_DIMS, 768),
    batchSize: num(process.env.EMBED_BATCH_SIZE, 16),
  },
  geminiApiKey: process.env.GEMINI_API_KEY,
  groqApiKey: process.env.GROQ_API_KEY,
  ollamaUrl: process.env.OLLAMA_URL || 'http://localhost:11434',
  aiMinIntervalMs: num(process.env.AI_MIN_INTERVAL_MS, 700),
  rag: {
    chunkTokens: num(process.env.CHUNK_TOKENS, 650),
    overlapTokens: num(process.env.CHUNK_OVERLAP_TOKENS, 100),
    topK: num(process.env.TOP_K, 6),
    threshold: num(process.env.SIMILARITY_THRESHOLD, 0.55),
    historyMessages: num(process.env.HISTORY_MESSAGES, 6),
  },
  maxUploadBytes: num(process.env.MAX_UPLOAD_MB, 15) * 1024 * 1024,
};

export function assertRuntimeEnv() {
  const missing = [];
  if (!env.databaseUrl) missing.push('DATABASE_URL');
  if (!env.jwtSecret || env.jwtSecret.length < 24) missing.push('JWT_SECRET (min 24 chars)');
  if ((env.llm.provider === 'gemini' || env.embed.provider === 'gemini') && !env.geminiApiKey)
    missing.push('GEMINI_API_KEY');
  if (env.llm.provider === 'groq' && !env.groqApiKey) missing.push('GROQ_API_KEY');
  if (missing.length) throw new Error(`Missing/invalid environment: ${missing.join(', ')}`);
}
