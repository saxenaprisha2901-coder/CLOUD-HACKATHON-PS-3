import path from 'node:path';
import { SYSTEM_PARAMS } from '../config.js';

/**
 * Inspect the leading magic bytes of a file buffer so a renamed executable
 * (e.g., malware.exe renamed to notes.pdf) is still rejected.
 */
function hasValidMagicBytes(extension, buffer) {
  if (!buffer || buffer.length < 4) return false;

  if (extension === 'pdf') {
    // "%PDF-"
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }

  if (extension === 'png') {
    // 89 50 4E 47 0D 0A 1A 0A
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(sig);
  }

  if (extension === 'jpg' || extension === 'jpeg') {
    // FF D8 FF
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (extension === 'docx') {
    // DOCX files are ZIP archives starting with PK\x03\x04
    const isZip =
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
      (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08);
    return isZip;
  }

  return false;
}

const CANONICAL_MIME = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/**
 * Validates file extension, MIME type (when provided), and magic bytes.
 * Returns { valid, extension, mimeType, error }.
 */
export function validateUploadedFile(file) {
  if (!file || !file.buffer || file.buffer.length === 0) {
    return { valid: false, error: 'Uploaded file is empty or missing.' };
  }

  const ext = path
    .extname(file.originalname || '')
    .replace('.', '')
    .toLowerCase();

  if (!ext || !SYSTEM_PARAMS.ALLOWED_EXTENSIONS.includes(ext)) {
    return {
      valid: false,
      error: `File type ".${ext || 'unknown'}" is not allowed. Only ${SYSTEM_PARAMS.ALLOWED_TYPES_LABEL} files are accepted.`,
    };
  }

  const reportedMime = (file.mimetype || '').toLowerCase().trim();
  if (
    reportedMime &&
    reportedMime !== 'application/octet-stream' &&
    !SYSTEM_PARAMS.ALLOWED_MIME_TYPES[reportedMime]
  ) {
    return {
      valid: false,
      error: `MIME type "${reportedMime}" is not allowed. Only ${SYSTEM_PARAMS.ALLOWED_TYPES_LABEL} files are accepted.`,
    };
  }

  if (!hasValidMagicBytes(ext, file.buffer)) {
    return {
      valid: false,
      error: `File content does not match the ".${ext}" format. Please upload a valid ${ext.toUpperCase()} file.`,
    };
  }

  return {
    valid: true,
    extension: ext === 'jpeg' ? 'jpg' : ext,
    mimeType: CANONICAL_MIME[ext],
  };
}
