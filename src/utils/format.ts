/**
 * Formatting helpers (pure functions — safe to unit test).
 */

/** Format a byte count as a human-readable string, e.g. "1.2 MB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[unitIndex]}`;
}

/** Format image dimensions, e.g. "3024 × 4032". */
export function formatDimensions(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    return '—';
  }
  return `${Math.round(width)} × ${Math.round(height)}`;
}

/** Format a timestamp as a short date, e.g. "1 Dec 2026". */
export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Format a timestamp as date + time, e.g. "1 Dec 2026, 14:32". */
export function formatDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Clamp a number into [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Format a slider value (0–100) as a whole-number percent string. */
export function formatPercent(value: number): string {
  return `${Math.round(clamp(value, 0, 100))}%`;
}
