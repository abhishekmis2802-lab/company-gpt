import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.js';
import { createThrottle, withRetry, withTimeout } from '../../utils/retry.js';

/**
 * Provider abstraction. Two interfaces:
 *   embedTexts(texts, taskType)  -> number[][]   (taskType: 'document' | 'query')
 *   generateAnswer({ system, messages }) -> { text, inputTokens, outputTokens, provider }
 *
 * Chat: an ordered fallback chain (LLM_PROVIDERS=groq,gemini,openai). The first provider answers;
 * if it fails (rate limit, outage, bad key, timeout ...) the next one is tried.
 * Embeddings: ONE provider only (EMBED_PROVIDER) - vectors from different models must never be mixed.
 */

const throttle = createThrottle(env.aiMinIntervalMs);
let _gemini;
const gemini = () => (_gemini ??= new GoogleGenAI({ apiKey: env.geminiApiKey }));

export function normalize(vec) {
  const norm = Math.sqrt(vec.reduce((s, x) => s + x * x, 0)) || 1;
  return vec.map((x) => x / norm);
}

/** Truncate (Matryoshka-style) to EMBED_DIMS and normalise. Never pads: too-short vectors are a config error. */
export function fit(vec) {
  if (vec.length < env.embed.dims) {
    throw new Error(`Embedding model returned ${vec.length} dimensions but EMBED_DIMS=${env.embed.dims}. Lower EMBED_DIMS or pick another model.`);
  }
  return normalize(vec.slice(0, env.embed.dims));
}

const httpError = (label, status, body) =>
  Object.assign(new Error(`${label} failed: ${status} ${String(body).slice(0, 300)}`), { status });

// ---------- Gemini ----------
async function geminiEmbed(texts, taskType) {
  const res = await gemini().models.embedContent({
    model: env.embed.model,
    contents: texts,
    config: {
      taskType: taskType === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
      outputDimensionality: env.embed.dims,
    },
  });
  const embs = res.embeddings || [];
  if (embs.length !== texts.length) throw new Error('Embedding response size mismatch');
  // Truncated (MRL) vectors are not unit length, so normalise them.
  return embs.map((e) => normalize(e.values));
}

async function geminiGenerate(p, { system, messages }) {
  const res = await gemini().models.generateContent({
    model: p.model,
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    config: {
      systemInstruction: system,
      temperature: env.llm.temperature,
      maxOutputTokens: env.llm.maxOutputTokens,
    },
  });
  return {
    text: res.text || '',
    inputTokens: res.usageMetadata?.promptTokenCount ?? null,
    outputTokens: res.usageMetadata?.candidatesTokenCount ?? null,
  };
}

// ---------- OpenAI-compatible (Groq, OpenAI, OpenRouter, custom ...) ----------
// Reasoning families (o-series, gpt-5) only accept the default temperature.
const supportsTemperature = (model) => !/^(o\d|gpt-5)/i.test(String(model).split('/').pop());

async function compatGenerate(p, { system, messages }) {
  const body = {
    model: p.model,
    messages: [{ role: 'system', content: system }, ...messages],
    [p.tokenParam]: env.llm.maxOutputTokens,
  };
  if (supportsTemperature(p.model)) body.temperature = env.llm.temperature;
  const r = await fetch(`${String(p.baseUrl).replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(env.llm.timeoutMs),
  });
  if (!r.ok) throw httpError(`${p.name} chat`, r.status, await r.text());
  const data = await r.json();
  return {
    text: data.choices?.[0]?.message?.content || '',
    inputTokens: data.usage?.prompt_tokens ?? null,
    outputTokens: data.usage?.completion_tokens ?? null,
  };
}

async function openaiEmbed(texts, taskType) {
  const { baseUrl, apiKey, model, dims, sendDimensions, taskStyle } = env.embed;
  const body = { model, input: texts };
  if (sendDimensions) body.dimensions = dims;
  if (taskStyle === 'jina') body.task = taskType === 'query' ? 'retrieval.query' : 'retrieval.passage';
  const r = await fetch(`${String(baseUrl).replace(/\/$/, '')}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw httpError('Embedding', r.status, await r.text());
  const data = await r.json();
  const rows = [...(data.data || [])].sort((a, b) => a.index - b.index);
  if (rows.length !== texts.length) throw new Error('Embedding response size mismatch');
  return rows.map((d) => fit(d.embedding));
}

// ---------- Ollama (fully local, free, private) ----------
async function ollamaEmbed(texts) {
  const r = await fetch(`${env.ollamaUrl}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: env.embed.model, input: texts }),
  });
  if (!r.ok) throw Object.assign(new Error(`Ollama embed failed: ${r.status}`), { status: r.status });
  const data = await r.json();
  return data.embeddings.map((v) => normalize(v.slice(0, env.embed.dims)));
}

async function ollamaGenerate(p, { system, messages }) {
  const r = await fetch(`${env.ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: p.model,
      stream: false,
      options: { temperature: env.llm.temperature, num_predict: env.llm.maxOutputTokens },
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  });
  if (!r.ok) throw Object.assign(new Error(`Ollama chat failed: ${r.status}`), { status: r.status });
  const data = await r.json();
  return { text: data.message?.content || '', inputTokens: data.prompt_eval_count ?? null, outputTokens: data.eval_count ?? null };
}

const embedImpl = { gemini: geminiEmbed, ollama: ollamaEmbed, openai: openaiEmbed };
const genImpl = { gemini: geminiGenerate, ollama: ollamaGenerate, 'openai-compat': compatGenerate };

export async function embedTexts(texts, taskType = 'document') {
  const fn = embedImpl[env.embed.provider];
  if (!fn) throw new Error(`Unknown EMBED_PROVIDER ${env.embed.provider}`);
  const out = [];
  for (let i = 0; i < texts.length; i += env.embed.batchSize) {
    const batch = texts.slice(i, i + env.embed.batchSize);
    const vecs = await throttle(() =>
      withRetry(() => withTimeout(fn(batch, taskType), 60000, 'embedding'), { baseMs: env.aiRetryBaseMs }),
    );
    out.push(...vecs);
  }
  return out;
}

export async function generateAnswer(args) {
  const chain = env.llm.providers;
  let lastErr;
  for (const p of chain) {
    const fn = genImpl[p.type];
    if (!fn) {
      lastErr = new Error(`Unknown LLM provider ${p.name}`);
      continue;
    }
    try {
      const result = await throttle(() =>
        withRetry(() => withTimeout(fn(p, args), env.llm.timeoutMs, `generation (${p.name})`), {
          // With a fallback available, fail over quickly instead of waiting on long backoffs.
          retries: chain.length > 1 ? 1 : 2,
          baseMs: env.aiRetryBaseMs,
        }),
      );
      return { ...result, provider: p.name };
    } catch (err) {
      lastErr = err;
      console.warn(`[ai] ${p.name} failed (${err.status ?? err.code ?? 'error'}): ${String(err.message).slice(0, 160)}${chain.length > 1 ? ' - trying next provider' : ''}`);
    }
  }
  throw lastErr;
}

export const toVectorLiteral = (vec) => `[${vec.join(',')}]`;
