import 'dotenv/config';
import path from 'node:path';

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const flag = (v, d) => (v === undefined || v === '' ? d : !/^(false|0|no|off)$/i.test(String(v)));

/**
 * Chat providers that speak the OpenAI "chat/completions" protocol. To support another one
 * (Together, Mistral, DeepSeek, a self-hosted vLLM ...) use the generic "custom" entry:
 *   LLM_PROVIDERS=...,custom  CUSTOM_BASE_URL=https://host/v1  CUSTOM_API_KEY=...  CUSTOM_MODEL=...
 */
const COMPAT = {
  groq: { baseUrl: 'https://api.groq.com/openai/v1', keyVar: 'GROQ_API_KEY', tokenParam: 'max_tokens' },
  openai: { baseUrl: 'https://api.openai.com/v1', keyVar: 'OPENAI_API_KEY', tokenParam: 'max_completion_tokens' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', keyVar: 'OPENROUTER_API_KEY', tokenParam: 'max_tokens' },
  custom: { baseUrl: process.env.CUSTOM_BASE_URL, keyVar: 'CUSTOM_API_KEY', tokenParam: 'max_tokens' },
};
export const KNOWN_PROVIDERS = [...Object.keys(COMPAT), 'gemini', 'ollama'];
export const KNOWN_EMBED_PROVIDERS = ['ollama', 'gemini', 'openai'];

const ollamaUrl = process.env.OLLAMA_URL || 'http://localhost:11434';

/**
 * Ordered fallback chain. LLM_PROVIDERS="groq,gemini,openai": the first provider answers; if it fails
 * (rate limit, outage, bad key ...) the next one is tried. The old single-provider variables
 * LLM_PROVIDER / LLM_MODEL still work. Model per provider: GROQ_MODEL, GEMINI_MODEL, OPENAI_MODEL ...
 */
function buildChatProviders() {
  const names = list(process.env.LLM_PROVIDERS || process.env.LLM_PROVIDER || 'gemini').map((n) => n.toLowerCase());
  return [...new Set(names)].map((name, i) => {
    const model =
      process.env[`${name.toUpperCase()}_MODEL`] ||
      (i === 0 ? process.env.LLM_MODEL : undefined) ||
      (name === 'gemini' ? 'gemini-3.1-flash-lite' : undefined);
    if (COMPAT[name]) {
      const c = COMPAT[name];
      return { name, type: 'openai-compat', model, baseUrl: c.baseUrl, keyVar: c.keyVar, apiKey: process.env[c.keyVar], tokenParam: c.tokenParam };
    }
    if (name === 'gemini') return { name, type: 'gemini', model, keyVar: 'GEMINI_API_KEY', apiKey: process.env.GEMINI_API_KEY };
    if (name === 'ollama') return { name, type: 'ollama', model, baseUrl: ollamaUrl };
    return { name, type: 'unknown', model };
  });
}

const chatProviders = buildChatProviders();
const embedProvider = (process.env.EMBED_PROVIDER || 'gemini').toLowerCase();

export const env = {
  port: num(process.env.PORT, 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  // RENDER_EXTERNAL_URL is set automatically on Render; allowing it keeps same-origin hosting working out of the box.
  corsOrigin: [
    ...(process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
    ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : []),
  ],
  serveFrontend: flag(process.env.SERVE_FRONTEND, true),
  storageDir: path.resolve(process.env.STORAGE_DIR || './storage'),
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: flag(process.env.DATABASE_SSL, false),
  jwtSecret: process.env.JWT_SECRET,
  accessTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshDays: num(process.env.REFRESH_TOKEN_DAYS, 7),
  llm: {
    providers: chatProviders,
    provider: chatProviders[0]?.name, // primary (kept for backwards compatibility)
    model: chatProviders[0]?.model,
    temperature: num(process.env.LLM_TEMPERATURE, 0.2),
    maxOutputTokens: num(process.env.LLM_MAX_OUTPUT_TOKENS, 1024),
    timeoutMs: num(process.env.LLM_TIMEOUT_MS, 45000),
  },
  embed: {
    provider: embedProvider,
    model: process.env.EMBED_MODEL || 'gemini-embedding-001',
    dims: num(process.env.EMBED_DIMS, 768),
    batchSize: num(process.env.EMBED_BATCH_SIZE, 16),
    // Used when EMBED_PROVIDER=openai (any OpenAI-compatible /embeddings endpoint):
    baseUrl: process.env.EMBED_BASE_URL || 'https://api.openai.com/v1',
    apiKey: process.env.EMBED_API_KEY || process.env.OPENAI_API_KEY,
    sendDimensions: flag(process.env.EMBED_SEND_DIMENSIONS, true),
    // 'jina' adds task=retrieval.passage / retrieval.query, which Jina's retrieval models need for best quality.
    taskStyle: String(process.env.EMBED_TASK_STYLE || '').toLowerCase(),
  },
  geminiApiKey: process.env.GEMINI_API_KEY,
  ollamaUrl,
  aiMinIntervalMs: num(process.env.AI_MIN_INTERVAL_MS, 700),
  aiRetryBaseMs: num(process.env.AI_RETRY_BASE_MS, 1000),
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
  const missing = new Set();
  if (!env.databaseUrl) missing.add('DATABASE_URL');
  if (!env.jwtSecret || env.jwtSecret.length < 24) missing.add('JWT_SECRET (min 24 chars)');

  for (const p of env.llm.providers) {
    if (p.type === 'unknown') {
      missing.add(`LLM_PROVIDERS contains unknown provider "${p.name}" (use: ${KNOWN_PROVIDERS.join(', ')})`);
      continue;
    }
    if (p.type !== 'ollama' && !p.apiKey) missing.add(p.keyVar);
    if (!p.model) missing.add(`${p.name.toUpperCase()}_MODEL`);
    if (p.name === 'custom' && !p.baseUrl) missing.add('CUSTOM_BASE_URL');
  }

  const e = env.embed;
  if (!KNOWN_EMBED_PROVIDERS.includes(e.provider)) {
    missing.add(`EMBED_PROVIDER "${e.provider}" is unknown (use: ${KNOWN_EMBED_PROVIDERS.join(', ')})`);
  } else {
    if (e.provider === 'gemini' && !env.geminiApiKey) missing.add('GEMINI_API_KEY (needed for EMBED_PROVIDER=gemini)');
    if (e.provider === 'openai' && !e.apiKey) missing.add('EMBED_API_KEY or OPENAI_API_KEY (needed for EMBED_PROVIDER=openai)');
  }
  if (missing.size) throw new Error(`Missing/invalid environment: ${[...missing].join(', ')}`);
}
