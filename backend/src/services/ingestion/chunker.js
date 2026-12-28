/**
 * Word-window chunker with overlap. Tokens are estimated (~1.3 tokens per word for English),
 * which is good enough for chunk sizing. Chunks never cross page boundaries so page numbers stay accurate.
 *
 * @param pages [{ page: number|null, text: string }]
 * @returns [{ text, page }]
 */
export const TOKENS_PER_WORD = 1.3;

export function estimateTokens(text) {
  return Math.ceil(text.split(/\s+/).filter(Boolean).length * TOKENS_PER_WORD);
}

export function chunkPages(pages, { chunkTokens = 650, overlapTokens = 100 } = {}) {
  const windowWords = Math.max(20, Math.floor(chunkTokens / TOKENS_PER_WORD));
  const overlapWords = Math.min(Math.floor(overlapTokens / TOKENS_PER_WORD), Math.floor(windowWords / 2));
  const step = windowWords - overlapWords;
  const chunks = [];
  for (const { page, text } of pages) {
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    for (let start = 0; start < words.length; start += step) {
      const slice = words.slice(start, start + windowWords);
      chunks.push({ text: slice.join(' '), page: page ?? null });
      if (start + windowWords >= words.length) break;
    }
  }
  return chunks;
}

/** Normalise extracted text: unify newlines, collapse whitespace, strip control chars. */
export function cleanText(raw) {
  return String(raw)
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
