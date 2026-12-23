/**
 * Shared noop rejection handler for fire-and-forget promises.
 *
 * Using a single named function instead of inline `.catch(() => {})` arrows
 * keeps the call sites readable and avoids one uncovered anonymous function
 * per call site in coverage reports. Errors that matter are handled inside
 * the called functions themselves (they catch and report via handleError).
 */
export function ignoreRejection(): void {
  // Intentionally empty: fire-and-forget callers opt out of rejection handling.
}
