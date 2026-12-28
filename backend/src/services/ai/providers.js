import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.js';
import { createThrottle, withRetry, withTimeout } from '../../utils/retry.js';

/**
 * Provider abstraction. Two interfaces:
 *   embedTexts(texts, taskType)  -> number[][]   (taskType: 'document' | 'query')
 *   generate({ system, messages }) -> { text, inputTokens, outputTokens }
 * Switch providers with LLM_PROVIDER / EMBED_PROVIDER env vars.
 */

const throttle = createThrottle(env.aiMinIntervalMs);
let _gemini;
const gemini = () => (_gemini ??= new GoogleGenAI({ apiKey: env.geminiApiKey }));

export function normalize(vec) {
  const norm = Math.sqrt(vec.reduce((s, x) => s + x * x, 0)) || 1;
  return vec.map((x) => x / norm);
}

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

async function geminiGenerate({ system, messages }) {
  const res = await gemini().models.generateContent({
    model: env.llm.model,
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

async function ollamaGenerate({ system, messages }) {
  const r = await fetch(`${env.ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.llm.model,
      stream: false,
      options: { temperature: env.llm.temperature, num_predict: env.llm.maxOutputTokens },
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  });
  if (!r.ok) throw Object.assign(new Error(`Ollama chat failed: ${r.status}`), { status: r.status });
  const data = await r.json();
  return { text: data.message?.content || '', inputTokens: data.prompt_eval_count ?? null, outputTokens: data.eval_count ?? null };
}

// ---------- Groq (OpenAI-compatible chat API; generation only, no embeddings) ----------
async function groqGenerate({ system, messages }) {
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.groqApiKey}` },
    body: JSON.stringify({
      model: env.llm.model,
      temperature: env.llm.temperature,
      max_tokens: env.llm.maxOutputTokens,
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  });
  if (!r.ok) {
    const body = await r.text();
    throw Object.assign(new Error(`Groq chat failed: ${r.status} ${body.slice(0, 300)}`), { status: r.status });
  }
  const data = await r.json();
  return {
    text: data.choices?.[0]?.message?.content || '',
    inputTokens: data.usage?.prompt_tokens ?? null,
    outputTokens: data.usage?.completion_tokens ?? null,
  };
}
const embedImpl = { gemini: geminiEmbed, ollama: ollamaEmbed };
const genImpl = { gemini: geminiGenerate, ollama: ollamaGenerate, groq: groqGenerate };

export async function embedTexts(texts, taskType = 'document') {
  const fn = embedImpl[env.embed.provider];
  if (!fn) throw new Error(`Unknown EMBED_PROVIDER ${env.embed.provider}`);
  const out = [];
  for (let i = 0; i < texts.length; i += env.embed.batchSize) {
    const batch = texts.slice(i, i + env.embed.batchSize);
    const vecs = await throttle(() => withRetry(() => withTimeout(fn(batch, taskType), 60000, 'embedding')));
    out.push(...vecs);
  }
  return out;
}

export async function generateAnswer(args) {
  const fn = genImpl[env.llm.provider];
  if (!fn) throw new Error(`Unknown LLM_PROVIDER ${env.llm.provider}`);
  return throttle(() => withRetry(() => withTimeout(fn(args), env.llm.timeoutMs, 'generation'), { retries: 2 }));
}

export const toVectorLiteral = (vec) => `[${vec.join(',')}]`;
