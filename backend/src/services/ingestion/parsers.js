import mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { cleanText } from './chunker.js';

export const ALLOWED_TYPES = {
  pdf: { exts: ['.pdf'] },
  docx: { exts: ['.docx'] },
  xlsx: { exts: ['.xlsx'] },
  txt: { exts: ['.txt', '.md'] },
};

export function detectType(fileName) {
  const lower = fileName.toLowerCase();
  for (const [type, { exts }] of Object.entries(ALLOWED_TYPES)) if (exts.some((e) => lower.endsWith(e))) return type;
  return null;
}

/** Verify the file content matches the claimed type (magic bytes), not just the extension. */
export function checkFileSecurity(buffer, type) {
  if (!buffer?.length) return 'File is empty';
  const head = buffer.subarray(0, 8);
  if (type === 'pdf' && !buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) return 'File content is not a valid PDF';
  if ((type === 'docx' || type === 'xlsx') && !(head[0] === 0x50 && head[1] === 0x4b)) return `File content is not a valid ${type.toUpperCase()}`;
  if (type === 'txt' && buffer.subarray(0, 4096).includes(0)) return 'Text file contains binary data';
  return null;
}

/** @returns [{ page: number|null, text }] */
export async function extractPages(buffer, type) {
  switch (type) {
    case 'pdf': {
      const pages = [];
      await pdfParse(buffer, {
        pagerender: async (pageData) => {
          const tc = await pageData.getTextContent();
          const text = tc.items.map((i) => i.str).join(' ');
          pages.push({ page: pages.length + 1, text: cleanText(text) });
          return text;
        },
      });
      return pages.filter((p) => p.text);
    }
    case 'docx': {
      const { value } = await mammoth.extractRawText({ buffer });
      return [{ page: null, text: cleanText(value) }];
    }
    case 'xlsx': {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const pages = [];
      wb.eachSheet((ws) => {
        const rows = [];
        let headers = null;
        ws.eachRow((row) => {
          const vals = row.values.slice(1).map((v) => (v && typeof v === 'object' ? (v.text ?? v.result ?? '') : (v ?? '')));
          if (!headers) {
            headers = vals.map((v) => String(v));
            return;
          }
          const line = vals.map((v, i) => (String(v) !== '' ? `${headers[i] || `col${i + 1}`}: ${v}` : null)).filter(Boolean).join(' | ');
          if (line) rows.push(line);
        });
        if (rows.length) pages.push({ page: null, text: cleanText(`Sheet: ${ws.name}\n${rows.join('\n')}`) });
      });
      return pages;
    }
    case 'txt':
      return [{ page: null, text: cleanText(buffer.toString('utf8')) }];
    default:
      throw new Error(`Unsupported type ${type}`);
  }
}
