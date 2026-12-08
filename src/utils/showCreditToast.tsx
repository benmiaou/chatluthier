import { notifications } from '@mantine/notifications';
import { SETTINGS } from '../constants/settings';
import { sanitizeCreditHtml } from './sanitizeHtml';

/**
 * Credit toasts are deliberately NON-BLOCKING:
 * - the notifications root has pointer-events: none (see notificationFix.css),
 *   so only the toast itself is clickable and the rest of the UI stays usable;
 * - on mobile the toast is a slim bar (max 2 lines) pinned ABOVE the bottom
 *   strip (background music player + footer) so it never covers the controls;
 * - every toast has a close button and auto-closes quickly;
 * - on mobile, toasts are queued one at a time (capped) so rapid sound changes
 *   don't pile up.
 */

const MOBILE_MAX_QUEUE = 3;
const MOBILE_AUTO_CLOSE_MS = 5000;
const DESKTOP_AUTO_CLOSE_MS = 6000;

const creditQueue: Array<{
  id: string;
  soundName: string;
  creditHtml: string;
  resolve: () => void;
}> = [];
let isShowingCredit = false;
let currentCreditId: string | null = null;

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 48em)').matches;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Show a credit attribution toast with the HTML credit string from the JSON data.
 * The credit HTML is sanitized (scripts, event handlers, iframes stripped, links
 * forced to target=_blank rel=noopener) before rendering.
 */
export function showCreditToast(soundName: string, rawCreditHtml: string): void {
  let creditHtml = sanitizeCreditHtml(rawCreditHtml);

  // Wrap content in proper HTML structure if not already wrapped
  if (creditHtml && !creditHtml.startsWith('<p') && !creditHtml.startsWith('<div')) {
    creditHtml = `<p class="attribution">${creditHtml}</p>`;
  }

  if (isMobileViewport()) {
    const id = `credit-mobile-${soundName}`;
    // Dedupe: same sound already showing or queued
    if (id === currentCreditId || creditQueue.some((q) => q.id === id)) {
      return;
    }
    const item = {
      id,
      soundName,
      creditHtml,
      resolve: () => {
        isShowingCredit = false;
        currentCreditId = null;
        const next = creditQueue.shift();
        if (next) {
          isShowingCredit = true;
          currentCreditId = next.id;
          showMobileCreditToast(next.soundName, next.creditHtml, next.resolve);
        }
      },
    };

    if (isShowingCredit) {
      // Queue full: ignore the new toast — never let the queue lag behind playback
      if (creditQueue.length >= MOBILE_MAX_QUEUE) {
        return;
      }
      creditQueue.push(item);
    } else {
      isShowingCredit = true;
      currentCreditId = id;
      showMobileCreditToast(soundName, creditHtml, item.resolve);
    }
  } else {
    showDesktopCreditToast(soundName, creditHtml);
  }
}

/** Mobile: slim bar above the bottom strip, max 2 lines, dismissible */
function showMobileCreditToast(soundName: string, creditHtml: string, onClose: () => void): void {
  notifications.show({
    id: `credit-mobile-${soundName}`,
    message: (
      <div
        className="credit-line"
        style={{
          fontSize: 11,
          lineHeight: 1.35,
          pointerEvents: 'auto',
          maxWidth: 'calc(100vw - 88px)', // keep room for the close button
          wordBreak: 'break-word',
          display: '-webkit-box',
          WebkitBoxOrient: 'vertical',
          WebkitLineClamp: 2,
          overflow: 'hidden',
        }}
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{
          __html: `<strong>${escapeHtml(soundName)}</strong><span class="credit-sep"> — </span>${creditHtml}`,
        }}
      />
    ),
    autoClose: MOBILE_AUTO_CLOSE_MS,
    withCloseButton: true,
    color: 'dark',
    position: 'bottom-center',
    style: {
      // sit above the background-music strip + footer so controls stay reachable
      bottom: SETTINGS.BACKGROUND_MUSIC_HEIGHT_MOBILE + SETTINGS.FOOTER_HEIGHT + 8,
      left: 12,
      right: 12,
      zIndex: 200,
    },
    classNames: {
      root: 'credit-toast-mobile credit-notification-mobile',
    },
    onClose: () => {
      onClose();
    },
  });
}

/** Desktop: compact card under the header, top-right */
function showDesktopCreditToast(soundName: string, creditHtml: string): void {
  notifications.show({
    id: `credit-desktop-${soundName}`,
    title: soundName,
    message: (
      <div
        style={{
          fontSize: 11,
          lineHeight: 1.4,
          pointerEvents: 'auto',
          maxWidth: 320,
          wordBreak: 'break-word',
          whiteSpace: 'normal',
        }}
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: creditHtml }}
      />
    ),
    autoClose: DESKTOP_AUTO_CLOSE_MS,
    withCloseButton: true,
    color: 'dark',
    position: 'top-right',
    style: {
      top: SETTINGS.HEADER_HEIGHT + SETTINGS.HEADER_PADDING,
      zIndex: 100,
    },
    classNames: {
      root: 'credit-toast credit-notification',
      title: 'credit-toast-title',
    },
  });
}

/**
 * Clear all credit notifications
 */
export function clearCreditToasts(): void {
  notifications.clean();
  creditQueue.length = 0;
  isShowingCredit = false;
  currentCreditId = null;
}
