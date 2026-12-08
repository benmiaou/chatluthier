/**
 * Per-client sliding-window rate limiter for WebSocket messages.
 */

const MAX_MESSAGES_PER_SECOND = 10;
const messageTimestamps = new Map();

function isRateLimited(clientId) {
  const now = Date.now();
  const timestamps = messageTimestamps.get(clientId) || [];
  const recentTimestamps = timestamps.filter((timestamp) => now - timestamp < 1000);

  if (recentTimestamps.length >= MAX_MESSAGES_PER_SECOND) {
    return true;
  }

  recentTimestamps.push(now);
  messageTimestamps.set(clientId, recentTimestamps);
  return false;
}

/** Drop the recorded timestamps for one key (e.g. when its socket closes). */
function forgetRateLimit(key) {
  messageTimestamps.delete(key);
}

function clearRateLimits() {
  messageTimestamps.clear();
}

module.exports = {
  MAX_MESSAGES_PER_SECOND,
  isRateLimited,
  forgetRateLimit,
  clearRateLimits,
};
