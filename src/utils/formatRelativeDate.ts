/**
 * Format a date as a short relative string ("just now", "5 min ago", "2 h ago",
 * "3 d ago"). Falls back to a locale date string beyond 7 days.
 */
export function formatRelativeDate(
  dateInput: string | number | Date,
  now: Date = new Date()
): string {
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const diffMs = now.getTime() - date.getTime();
  const absSec = Math.floor(Math.abs(diffMs) / 1000);

  if (absSec < 45) {
    return 'just now';
  }
  const absMin = Math.floor(absSec / 60);
  if (absMin < 60) {
    return `${absMin} min ago`;
  }
  const absHours = Math.floor(absMin / 60);
  if (absHours < 24) {
    return `${absHours} h ago`;
  }
  const absDays = Math.floor(absHours / 24);
  if (absDays < 7) {
    return `${absDays} d ago`;
  }
  return date.toLocaleDateString();
}
