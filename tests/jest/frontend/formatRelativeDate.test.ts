import { formatRelativeDate } from '../../../src/utils/formatRelativeDate';

describe('formatRelativeDate', () => {
  const now = new Date('2025-06-15T12:00:00Z');

  it('returns "just now" under 45 seconds', () => {
    expect(formatRelativeDate('2025-06-15T11:59:30Z', now)).toBe('just now');
    expect(formatRelativeDate('2025-06-15T12:00:00Z', now)).toBe('just now');
  });

  it('returns minutes under an hour', () => {
    expect(formatRelativeDate('2025-06-15T11:59:00Z', now)).toBe('1 min ago');
    expect(formatRelativeDate('2025-06-15T11:30:00Z', now)).toBe('30 min ago');
  });

  it('returns hours under a day', () => {
    expect(formatRelativeDate('2025-06-15T10:00:00Z', now)).toBe('2 h ago');
    expect(formatRelativeDate('2025-06-15T00:00:00Z', now)).toBe('12 h ago');
  });

  it('returns days under a week', () => {
    expect(formatRelativeDate('2025-06-13T12:00:00Z', now)).toBe('2 d ago');
  });

  it('falls back to a locale date beyond 7 days', () => {
    const result = formatRelativeDate('2025-06-01T12:00:00Z', now);
    expect(result).toBe(new Date('2025-06-01T12:00:00Z').toLocaleDateString());
    expect(result).not.toContain('ago');
  });

  it('returns empty string for invalid dates', () => {
    expect(formatRelativeDate('not-a-date', now)).toBe('');
  });

  it('accepts Date objects and timestamps', () => {
    expect(formatRelativeDate(new Date('2025-06-15T11:00:00Z'), now)).toBe('1 h ago');
    expect(formatRelativeDate(now.getTime() - 5 * 60 * 1000, now)).toBe('5 min ago');
  });
});
