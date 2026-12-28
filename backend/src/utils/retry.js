export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retry fn with exponential backoff + jitter. Only retries when shouldRetry(err) is true. */
export async function withRetry(fn, { retries = 4, baseMs = 1000, maxMs = 20000, shouldRetry = isRetryable } = {}) {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !shouldRetry(err)) throw err;
      const delay = Math.min(maxMs, baseMs * 2 ** attempt) * (0.75 + Math.random() * 0.5);
      await sleep(delay);
      attempt += 1;
    }
  }
}

export function isRetryable(err) {
  const status = err?.status ?? err?.code ?? err?.response?.status;
  if (status === 429 || status === 503 || status === 500 || status === 504) return true;
  const msg = String(err?.message || '');
  return /429|RESOURCE_EXHAUSTED|UNAVAILABLE|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
}

/** Serialises calls and enforces a minimum interval between them (free-tier rate limits). */
export function createThrottle(minIntervalMs) {
  let chain = Promise.resolve();
  let last = 0;
  return (fn) => {
    const run = chain.then(async () => {
      const wait = last + minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        return await fn();
      } finally {
        last = Date.now();
      }
    });
    chain = run.catch(() => {});
    return run;
  };
}

export function withTimeout(promise, ms, label = 'operation') {
  let t;
  const timeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(Object.assign(new Error(`${label} timed out`), { status: 504 })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}
