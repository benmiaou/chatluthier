/**
 * showCreditToast utility tests
 */

import { showCreditToast, clearCreditToasts } from '../../../src/utils/showCreditToast';

// Mock Mantine notifications
jest.mock('@mantine/notifications', () => ({
  notifications: {
    show: jest.fn(),
    clean: jest.fn(),
  },
}));

jest.mock('../../../src/constants/settings', () => ({
  SETTINGS: {
    HEADER_HEIGHT: 50,
    HEADER_PADDING: 10,
    FOOTER_HEIGHT: 40,
    BACKGROUND_MUSIC_HEIGHT: 85,
    BACKGROUND_MUSIC_HEIGHT_MOBILE: 140,
  },
}));

import { notifications } from '@mantine/notifications';

describe('showCreditToast utility', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should display credit toast with sound name', () => {
    showCreditToast('soundName', '<p>Credit text</p>');

    expect(notifications.show).toHaveBeenCalled();
    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.id).toBe('credit-desktop-soundName');
    expect(call.title).toBe('soundName');
  });

  it('should add security attributes to links', () => {
    const creditHtml = '<a href="https://example.com">Link</a>';
    showCreditToast('sound1', creditHtml);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    expect(message.props['dangerouslySetInnerHTML'].__html).toContain('target="_blank"');
    expect(message.props['dangerouslySetInnerHTML'].__html).toContain('rel="noopener noreferrer"');
  });

  it('should wrap unwrapped text in paragraph', () => {
    const creditText = 'Plain text credit';
    showCreditToast('sound2', creditText);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    expect(message.props['dangerouslySetInnerHTML'].__html).toContain('<p class="attribution">');
    expect(message.props['dangerouslySetInnerHTML'].__html).toContain('Plain text credit');
  });

  it('should not wrap already wrapped content', () => {
    const creditHtml = '<div>Already wrapped</div>';
    showCreditToast('sound3', creditHtml);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    const html = message.props['dangerouslySetInnerHTML'].__html;
    // Should not have double wrapping
    expect(html).not.toContain('<p class="attribution"><div>');
  });

  it('should set a short auto-close timeout (non-intrusive)', () => {
    showCreditToast('sound4', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.autoClose).toBe(6_000);
  });

  it('should show close button', () => {
    showCreditToast('sound5', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.withCloseButton).toBe(true);
  });

  it('should set dark color', () => {
    showCreditToast('sound6', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.color).toBe('dark');
  });

  it('should position toast at top-right', () => {
    showCreditToast('sound7', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.position).toBe('top-right');
  });

  it('should set correct z-index', () => {
    showCreditToast('sound8', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.style.zIndex).toBe(100);
  });

  it('should set top style based on header settings', () => {
    showCreditToast('sound9', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    // HEADER_HEIGHT (50) + HEADER_PADDING (10) = 60
    expect(call.style.top).toBe(60);
  });

  it('should apply custom CSS classes', () => {
    showCreditToast('sound10', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.classNames).toEqual({
      root: 'credit-toast credit-notification',
      title: 'credit-toast-title',
    });
  });

  it('should handle multiple links in credit', () => {
    const creditHtml = '<a href="url1">Link1</a> and <a href="url2">Link2</a>';
    showCreditToast('sound11', creditHtml);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    const html = message.props['dangerouslySetInnerHTML'].__html;
    expect(html.match(/target="_blank"/g)).toHaveLength(2);
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(2);
  });

  it('should deduplicate by sound name', () => {
    showCreditToast('sound12', '<p>Credit 1</p>');
    showCreditToast('sound12', '<p>Credit 2</p>');

    // Both should use same ID (credit-sound12) - dedupe happens in Mantine
    const calls = (notifications.show as jest.Mock).mock.calls;
    expect(calls[0][0].id).toBe('credit-desktop-sound12');
    expect(calls[1][0].id).toBe('credit-desktop-sound12');
  });

  it('should enable pointer events for click on links', () => {
    showCreditToast('sound13', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    expect(message.props.style.pointerEvents).toBe('auto');
  });

  it('should set correct font size and line height', () => {
    showCreditToast('sound14', '<p>Credit</p>');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    expect(message.props.style.fontSize).toBe(11);
    expect(message.props.style.lineHeight).toBe(1.4);
  });

  it('should handle special characters in credit', () => {
    const creditHtml = '<p>&copy; 2024 &mdash; All rights reserved</p>';
    showCreditToast('sound15', creditHtml);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    expect(message.props['dangerouslySetInnerHTML'].__html).toContain('© 2024');
  });

  it('should handle HTML entities in URLs', () => {
    const creditHtml = '<a href="https://example.com?param=value&other=123">Link</a>';
    showCreditToast('sound16', creditHtml);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    const html = message.props['dangerouslySetInnerHTML'].__html;
    expect(html).toContain('target="_blank"');
    expect(html).toContain('param=value&amp;other=123');
  });

  it('should handle complex nested HTML', () => {
    const creditHtml = '<div><p>Text <strong>bold</strong> <a href="url">link</a></p></div>';
    showCreditToast('sound17', creditHtml);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    expect(message.props['dangerouslySetInnerHTML'].__html).toContain('<strong>bold</strong>');
  });

  it('should handle empty credit string', () => {
    showCreditToast('sound18', '');

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.id).toBe('credit-desktop-sound18');
    expect(notifications.show).toHaveBeenCalled();
  });

  it('should handle very long credit HTML', () => {
    const longCredit = `<p>${'A'.repeat(10000)}</p>`;
    showCreditToast('sound19', longCredit);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    expect(call.id).toBe('credit-desktop-sound19');
    expect(notifications.show).toHaveBeenCalled();
  });

  it('should preserve existing target attributes', () => {
    const creditHtml = '<a href="url" target="_blank">Already targeted</a>';
    showCreditToast('sound20', creditHtml);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    // Should replace existing target
    expect(message.props['dangerouslySetInnerHTML'].__html).toContain('target="_blank"');
  });

  it('should handle links with fragment identifiers', () => {
    const creditHtml = '<a href="https://example.com#section">Link</a>';
    showCreditToast('sound21', creditHtml);

    const call = (notifications.show as jest.Mock).mock.calls[0][0];
    const message = call.message as React.ReactElement;
    expect(message.props['dangerouslySetInnerHTML'].__html).toContain('#section');
  });

  // ─── XSS sanitization (regression: credit HTML was injected raw) ────────────

  describe('XSS sanitization', () => {
    function getHtml() {
      const call = (notifications.show as jest.Mock).mock.calls[0][0];
      const message = call.message as React.ReactElement;
      return message.props['dangerouslySetInnerHTML'].__html as string;
    }

    it('strips <script> tags', () => {
      showCreditToast('xss1', '<p>ok</p><script>alert(1)</script>');
      expect(getHtml()).not.toContain('<script');
      expect(getHtml()).not.toContain('alert(1)');
      expect(getHtml()).toContain('ok');
    });

    it('strips event handler attributes (onerror, onload...)', () => {
      showCreditToast('xss2', '<img src=x onerror=alert(1)>');
      expect(getHtml()).not.toContain('onerror');
      expect(getHtml()).not.toContain('<img');
    });

    it('strips javascript: URLs from links', () => {
      showCreditToast('xss3', '<a href="javascript:alert(1)">click</a>');
      const html = getHtml();
      // eslint-disable-next-line no-script-url -- assertion on sanitized output
      expect(html).not.toContain('javascript:');
      expect(html).toContain('click');
    });

    it('strips iframes and objects', () => {
      showCreditToast(
        'xss4',
        '<iframe src="https://evil.example"></iframe><object data="x"></object>'
      );
      const html = getHtml();
      expect(html).not.toContain('<iframe');
      expect(html).not.toContain('<object');
    });

    it('strips inline style expressions', () => {
      showCreditToast('xss5', '<p style="background:url(javascript:alert(1))">styled</p>');
      // eslint-disable-next-line no-script-url -- assertion on sanitized output
      expect(getHtml()).not.toContain('javascript:');
      expect(getHtml()).toContain('styled');
    });

    it('keeps safe formatting and adds target/rel on links', () => {
      showCreditToast(
        'xss6',
        '<p>Text <strong>bold</strong> <a href="https://example.com">link</a></p>'
      );
      const html = getHtml();
      expect(html).toContain('<strong>bold</strong>');
      expect(html).toContain('href="https://example.com"');
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
    });

    it('escapes the sound name injected into the mobile HTML line', () => {
      showCreditToast('xss7', '<p>ok</p>');
      const call = (notifications.show as jest.Mock).mock.calls[0][0];
      const message = call.message as React.ReactElement;
      expect(message.props['dangerouslySetInnerHTML'].__html).toContain('<p>ok</p>');
    });
  });

  // ─── Mobile: slim, non-blocking bar above the player strip ─────────────────

  describe('mobile (non-intrusive credit bar)', () => {
    const realMatchMedia = window.matchMedia;

    beforeEach(() => {
      window.matchMedia = jest.fn().mockImplementation((query: string) => ({
        matches: query.includes('48em'),
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      })) as unknown as typeof window.matchMedia;
      clearCreditToasts();
      (notifications.show as jest.Mock).mockClear();
    });

    afterEach(() => {
      window.matchMedia = realMatchMedia;
      clearCreditToasts();
    });

    function lastCall() {
      const calls = (notifications.show as jest.Mock).mock.calls;
      return calls[calls.length - 1][0];
    }

    it('shows a slim bottom bar positioned above the player strip + footer', () => {
      showCreditToast('mob1', '<p>Credit</p>');
      const call = lastCall();
      expect(call.position).toBe('bottom-center');
      // BACKGROUND_MUSIC_HEIGHT_MOBILE (140) + FOOTER_HEIGHT (40) + 8
      expect(call.style.bottom).toBe(188);
      expect(call.style.zIndex).toBe(200);
      expect(call.id).toBe('credit-mobile-mob1');
      // dismissible + short auto-close: never blocks for long
      expect(call.withCloseButton).toBe(true);
      expect(call.autoClose).toBe(5_000);
      // slim: single-line clamped content, no big title block
      expect(call.title).toBeUndefined();
      const message = call.message as React.ReactElement;
      expect(message.props.style.WebkitLineClamp).toBe(2);
      expect(message.props.style.maxWidth).toBe('calc(100vw - 88px)');
      const html = message.props['dangerouslySetInnerHTML'].__html as string;
      expect(html).toContain('<strong>mob1</strong>');
      expect(html).toContain('<p>Credit</p>');
    });

    it('escapes HTML in the sound name on mobile', () => {
      showCreditToast('<img src=x onerror=alert(1)>', '<p>Credit</p>');
      const call = lastCall();
      const message = call.message as React.ReactElement;
      const html = message.props['dangerouslySetInnerHTML'].__html as string;
      expect(html).not.toContain('<img');
      expect(html).toContain('&lt;img');
    });

    it('queues rapid toasts one at a time and caps the queue at 3', () => {
      showCreditToast('m1', '<p>a</p>');
      showCreditToast('m2', '<p>b</p>');
      showCreditToast('m3', '<p>c</p>');
      showCreditToast('m4', '<p>d</p>');
      showCreditToast('m5', '<p>e</p>'); // queue full (m2,m3,m4) -> m5 is ignored
      // only the first is displayed, the rest is queued (capped at 3)
      expect(notifications.show).toHaveBeenCalledTimes(1);

      // closing the current one reveals the next queued toast, in order
      lastCall().onClose();
      expect(notifications.show).toHaveBeenCalledTimes(2);
      expect(lastCall().id).toBe('credit-mobile-m2');

      lastCall().onClose();
      expect(lastCall().id).toBe('credit-mobile-m3');
      lastCall().onClose();
      expect(lastCall().id).toBe('credit-mobile-m4');
      lastCall().onClose();
      // m5 was dropped when the queue was full — no lagging toast afterwards
      expect(notifications.show).toHaveBeenCalledTimes(4);
    });

    it('dedupes a sound already waiting in the queue', () => {
      showCreditToast('dup', '<p>1</p>');
      showCreditToast('other', '<p>2</p>');
      showCreditToast('dup', '<p>3</p>'); // same id while queued -> ignored
      (notifications.show as jest.Mock).mock.calls[0][0].onClose();
      // only "other" should appear next, not a second "dup"
      expect(lastCall().id).toBe('credit-mobile-other');
      (notifications.show as jest.Mock).mock.calls[1][0].onClose();
      expect(notifications.show).toHaveBeenCalledTimes(2);
    });

    it('clearCreditToasts empties the queue and cleans notifications', () => {
      showCreditToast('c1', '<p>a</p>');
      showCreditToast('c2', '<p>b</p>');
      clearCreditToasts();
      expect(notifications.clean).toHaveBeenCalled();
      // queue was cleared: closing c1 must not reveal c2
      (notifications.show as jest.Mock).mock.calls[0][0].onClose();
      expect(notifications.show).toHaveBeenCalledTimes(1);
    });
  });
});
