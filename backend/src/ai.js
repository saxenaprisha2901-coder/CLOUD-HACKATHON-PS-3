import { APP_CONFIG } from './config.js';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'your', 'are', 'was',
  'were', 'have', 'has', 'had', 'not', 'but', 'you', 'all', 'can', 'will',
  'one', 'more', 'use', 'used', 'using', 'into', 'about', 'other', 'such',
  'only', 'also', 'than', 'then', 'when', 'where', 'which', 'their', 'there',
  'been', 'would', 'could', 'should', 'from', 'page', 'pdf', 'obj', 'endobj',
  'stream', 'endstream', 'type', 'font', 'length', 'filter', 'flatedecode',
  'catalog', 'pages', 'media', 'box', 'xref', 'trailer', 'startxref',
]);

/**
 * Lightweight, dependency-free PDF plain-text extractor for AI summarization.
 * Reads ASCII text tokens inside parenthesized PDF text strings and filters
 * out binary/structural noise.
 */
function extractReadableTextFromPdf(buffer) {
  const raw = buffer.toString('latin1');
  const matches = raw.match(/\(([^()\\]{3,160})\)/g) || [];
  const cleaned = matches
    .map((chunk) => chunk.slice(1, -1).replace(/[^A-Za-z0-9.,:;!?'"\- ]+/g, ' ').trim())
    .filter((chunk) => /[A-Za-z]{3,}/.test(chunk))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 40) {
    return cleaned.slice(0, 1800);
  }
  return '';
}

/**
 * Simple keyword tagger (works locally, zero cost, zero API calls).
 */
function deriveKeywordTags(filename, text) {
  const combined = `${filename.replace(/[_\-.]+/g, ' ')} ${text}`.toLowerCase();
  const words = combined.match(/[a-z]{4,}/g) || [];
  const freq = new Map();

  for (const word of words) {
    if (STOP_WORDS.has(word)) continue;
    freq.set(word, (freq.get(word) || 0) + 1);
  }

  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([word]) => word);
}

/**
 * OPTIONAL AI BONUS: Generates auto-tags and a short summary for uploaded PDFs.
 * Uses the free Hugging Face Inference API when HF_API_TOKEN is set.
 * Gracefully falls back without failing uploads if no token is configured.
 */
export async function analyzePdfOptional({ buffer, filename }) {
  if (!APP_CONFIG.HF_API_TOKEN) {
    return {
      status: 'disabled',
      summary: null,
      tags: deriveKeywordTags(filename, ''),
    };
  }

  const text = extractReadableTextFromPdf(buffer);
  const tags = deriveKeywordTags(filename, text);

  if (!text) {
    return {
      status: 'no_text',
      summary: null,
      tags,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    const response = await fetch(
      `https://router.huggingface.co/hf-inference/models/${APP_CONFIG.HF_SUMMARY_MODEL}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${APP_CONFIG.HF_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inputs: text.slice(0, 1200),
          parameters: { max_length: 65, min_length: 18 },
        }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (!response.ok) {
      return { status: 'error', summary: null, tags };
    }

    const data = await response.json();
    const summaryText = Array.isArray(data)
      ? data[0]?.summary_text
      : data?.summary_text;

    return {
      status: summaryText ? 'completed' : 'error',
      summary: summaryText ? String(summaryText).trim() : null,
      tags,
    };
  } catch {
    return { status: 'error', summary: null, tags };
  }
}
