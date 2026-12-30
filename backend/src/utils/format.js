export function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value === 0) return '0 B';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(2)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatMB(bytes) {
  return `${(Number(bytes || 0) / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeFilename(rawName) {
  const base = String(rawName || 'file')
    .replace(/[/\\]/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return base.slice(0, 200) || 'file';
}

export function normalizeFilename(name) {
  return sanitizeFilename(name).toLowerCase();
}
