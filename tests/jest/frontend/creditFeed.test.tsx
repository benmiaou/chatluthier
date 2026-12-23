/**
 * creditFeed store tests — replaces the old showCreditToast utility tests.
 * Credits are no longer floating toasts: they are pushed into a shared store
 * rendered by the CreditFeed component (desktop panel / mobile banner).
 */

import { act, renderHook } from '@testing-library/react';
import {
  reportCredit,
  clearCreditFeed,
  purgeExpiredCredits,
  useCreditFeed,
  CREDIT_FEED_MAX_ENTRIES,
  CREDIT_ENTRY_TTL_MS,
} from '../../../src/utils/creditFeed';

describe('creditFeed store', () => {
  beforeEach(() => {
    clearCreditFeed();
  });

  it('stores a sanitized, wrapped credit entry', () => {
    const { result } = renderHook(() => useCreditFeed());

    act(() => {
      reportCredit('Rain', 'Rain by Artist');
    });

    expect(result.current).toHaveLength(1);
    expect(result.current[0].soundName).toBe('Rain');
    expect(result.current[0].id).toBe('credit-Rain');
    expect(result.current[0].creditHtml).toContain('<p class="attribution">');
    expect(result.current[0].creditHtml).toContain('Rain by Artist');
  });

  it('does not double-wrap already wrapped HTML', () => {
    const { result } = renderHook(() => useCreditFeed());

    act(() => {
      reportCredit('Wind', '<div>Already wrapped</div>');
    });

    expect(result.current[0].creditHtml).not.toContain('<p class="attribution"><div>');
    expect(result.current[0].creditHtml).toContain('<div>Already wrapped</div>');
  });

  it('ignores empty credits (nothing to attribute)', () => {
    const { result } = renderHook(() => useCreditFeed());

    act(() => {
      reportCredit('Silent', '');
    });

    expect(result.current).toHaveLength(0);
  });

  it('deduplicates by sound name: re-reporting moves the entry to the front', () => {
    const { result } = renderHook(() => useCreditFeed());

    act(() => {
      reportCredit('A', '<p>a</p>');
      reportCredit('B', '<p>b</p>');
      reportCredit('A', '<p>a2</p>');
    });

    expect(result.current).toHaveLength(2);
    expect(result.current[0].soundName).toBe('A');
    expect(result.current[0].creditHtml).toContain('a2');
    expect(result.current[1].soundName).toBe('B');
  });

  it('caps the feed at CREDIT_FEED_MAX_ENTRIES (oldest dropped)', () => {
    const { result } = renderHook(() => useCreditFeed());

    act(() => {
      for (let i = 0; i < CREDIT_FEED_MAX_ENTRIES + 3; i += 1) {
        reportCredit(`s${i}`, `<p>${i}</p>`);
      }
    });

    expect(result.current).toHaveLength(CREDIT_FEED_MAX_ENTRIES);
    expect(result.current[0].soundName).toBe(`s${CREDIT_FEED_MAX_ENTRIES + 2}`);
    expect(result.current.some((e) => e.soundName === 's0')).toBe(false);
  });

  it('expires entries older than the TTL via purgeExpiredCredits', () => {
    const { result } = renderHook(() => useCreditFeed());
    const t0 = 1_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(t0);

    act(() => {
      reportCredit('old', '<p>old</p>');
    });
    // age the entry beyond the TTL
    act(() => {
      purgeExpiredCredits(t0 + CREDIT_ENTRY_TTL_MS + 1);
    });

    expect(result.current).toHaveLength(0);
    nowSpy.mockRestore();
  });

  it('keeps fresh entries when purging', () => {
    const { result } = renderHook(() => useCreditFeed());
    const t0 = 1_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(t0);

    act(() => {
      reportCredit('fresh', '<p>fresh</p>');
    });
    act(() => {
      purgeExpiredCredits(t0 + CREDIT_ENTRY_TTL_MS - 1);
    });

    expect(result.current).toHaveLength(1);
    nowSpy.mockRestore();
  });

  it('clearCreditFeed empties the feed', () => {
    const { result } = renderHook(() => useCreditFeed());

    act(() => {
      reportCredit('A', '<p>a</p>');
      reportCredit('B', '<p>b</p>');
    });
    expect(result.current).toHaveLength(2);

    act(() => {
      clearCreditFeed();
    });
    expect(result.current).toHaveLength(0);
  });

  it('notifies subscribers when a credit is reported', () => {
    const { result } = renderHook(() => useCreditFeed());
    expect(result.current).toHaveLength(0);

    act(() => {
      reportCredit('Thunder', '<p>boom</p>');
    });

    expect(result.current).toHaveLength(1);
    expect(result.current[0].soundName).toBe('Thunder');
  });

  // ─── XSS sanitization (regression: credit HTML must never be stored raw) ────

  describe('XSS sanitization', () => {
    function reportAndGet(rawHtml: string): string {
      const { result } = renderHook(() => useCreditFeed());
      act(() => {
        reportCredit('xss', rawHtml);
      });
      return result.current[0].creditHtml;
    }

    // Parameterized (S5976): one test covering the repeated sanitize scenarios
    /* eslint-disable no-script-url -- sanitizer test fixtures, not executable URLs */
    it.each([
      {
        name: 'strips <script> tags',
        input: '<p>ok</p><script>alert(1)</script>',
        absent: ['<script', 'alert(1)'],
        present: ['ok'],
      },
      {
        name: 'strips event handler attributes',
        input: '<p>ok</p><img src=x onerror=alert(1)>',
        absent: ['onerror', '<img'],
        present: ['ok'],
      },
      {
        name: 'strips javascript: URLs from links',
        input: '<a href="javascript:alert(1)">click</a>',
        absent: ['javascript:'],
        present: ['click'],
      },
      {
        name: 'strips iframes and objects',
        input: '<p>ok</p><iframe src="https://evil.example"></iframe><object data="x"></object>',
        absent: ['<iframe', '<object'],
        present: ['ok'],
      },
    ])('$name', ({ input, absent, present }) => {
      const html = reportAndGet(input);
      for (const fragment of absent) {
        expect(html).not.toContain(fragment);
      }
      for (const fragment of present) {
        expect(html).toContain(fragment);
      }
    });
    /* eslint-enable no-script-url */

    it('stores nothing when the sanitized credit is empty', () => {
      const { result } = renderHook(() => useCreditFeed());
      act(() => {
        reportCredit('evil', '<img src=x onerror=alert(1)>');
      });
      expect(result.current).toHaveLength(0);
    });

    it('keeps safe formatting and forces target/rel on links', () => {
      const html = reportAndGet(
        '<p>Text <strong>bold</strong> <a href="https://example.com">link</a></p>'
      );
      expect(html).toContain('<strong>bold</strong>');
      expect(html).toContain('href="https://example.com"');
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
    });

    it('handles long credit HTML without truncation issues', () => {
      const html = reportAndGet(`<p>${'A'.repeat(10000)}</p>`);
      expect(html).toContain('A'.repeat(1000));
    });
  });
});
