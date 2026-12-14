import { useEffect, useSyncExternalStore } from 'react';
import { sanitizeCreditHtml } from './sanitizeHtml';

/**
 * Credit feed — replaces the old floating credit toasts.
 *
 * Instead of transient Mantine notifications, credits are pushed into a small
 * shared store and rendered in a fixed place in the layout:
 * - desktop: a panel under the Session panel (see CreditFeed variant="desktop");
 * - mobile: a slim banner between the top bar and the main page
 *   (see CreditFeed variant="mobile").
 *
 * Entries are deduplicated by sound name (re-reporting a sound moves it to the
 * front), capped, and expire after a TTL so the feed never grows stale.
 */

export const CREDIT_FEED_MAX_ENTRIES = 5;
export const CREDIT_ENTRY_TTL_MS = 15_000;

export interface CreditEntry {
  id: string;
  soundName: string;
  /** Sanitized credit HTML (links forced to target=_blank rel=noopener) */
  creditHtml: string;
  at: number;
}

let entries: CreditEntry[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): CreditEntry[] {
  return entries;
}

/**
 * Report the credit of a sound that just started playing.
 * The credit HTML is sanitized (scripts, event handlers, iframes stripped,
 * links forced to target=_blank rel=noopener) before being stored.
 */
export function reportCredit(soundName: string, rawCreditHtml: string): void {
  let creditHtml = sanitizeCreditHtml(rawCreditHtml);

  // Wrap content in proper HTML structure if not already wrapped
  if (creditHtml && !creditHtml.startsWith('<p') && !creditHtml.startsWith('<div')) {
    creditHtml = `<p class="attribution">${creditHtml}</p>`;
  }

  if (!creditHtml) {
    return;
  }

  const id = `credit-${soundName}`;
  entries = [
    { id, soundName, creditHtml, at: Date.now() },
    ...entries.filter((entry) => entry.id !== id),
  ].slice(0, CREDIT_FEED_MAX_ENTRIES);
  emit();
}

/** Remove expired entries; emits only when something was actually removed. */
export function purgeExpiredCredits(now: number = Date.now()): void {
  const next = entries.filter((entry) => now - entry.at < CREDIT_ENTRY_TTL_MS);
  if (next.length !== entries.length) {
    entries = next;
    emit();
  }
}

/** Clear the whole feed. */
export function clearCreditFeed(): void {
  if (entries.length === 0) {
    return;
  }
  entries = [];
  emit();
}

/** Subscribe to the credit feed; expired entries are purged every second. */
export function useCreditFeed(): CreditEntry[] {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    const timer = setInterval(() => purgeExpiredCredits(), 1000);
    return () => clearInterval(timer);
  }, []);

  return snapshot;
}
