/**
 * Per-key sliding-window rate limiter for HTTP routes.
 *
 * Keyed by client IP (req.ip — respects `trust proxy` when the app runs behind
 * nginx, so X-Forwarded-For is honored instead of the proxy's own address).
 * Used on the auth endpoints to slow down account-creating / credential-stuffing
 * bots without affecting normal users.
 */

/**
 * @param {object} options
 * @param {number} options.windowMs - sliding window size in milliseconds
 * @param {number} options.max - max requests allowed per key within the window
 * @param {string} [options.message] - error message sent with the 429 response
 * @param {(req: object) => boolean} [options.skip] - when true, the request passes through
 */
function createRateLimiter({
  windowMs,
  max,
  message = 'Too many requests, please try again later',
  skip,
}) {
  /** @type {Map<string, number[]>} key -> timestamps of recent requests */
  const hits = new Map();

  // Periodically drop expired entries so the map doesn't grow forever on long uptimes
  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of hits) {
      const recent = timestamps.filter((t) => now - t < windowMs);
      if (recent.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, recent);
      }
    }
  }, windowMs);
  sweeper.unref?.();

  return function rateLimit(req, res, next) {
    if (skip && skip(req)) {
      return next();
    }
    const key = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      res.setHeader('Retry-After', Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    recent.push(now);
    hits.set(key, recent);
    return next();
  };
}

module.exports = { createRateLimiter };
