/**
 * Lightweight in-memory sliding-window rate limiter to protect sensitive
 * authorization endpoints against brute-force code guessing.
 */
function createRateLimiter(options = {}) {
  const windowMs =
    typeof options.windowMs === "number" && options.windowMs > 0
      ? options.windowMs
      : 60 * 1000;
  const maxRequests =
    typeof options.maxRequests === "number" && options.maxRequests > 0
      ? options.maxRequests
      : 30;

  const hits = new Map();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const cutoff = now - windowMs;

    const recent = (hits.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((recent[0] + windowMs - now) / 1000)
      );
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        error: "Too many attempts. Please wait a moment and try again."
      });
    }

    recent.push(now);
    hits.set(key, recent);

    // Opportunistic cleanup so long-running containers stay bounded
    if (hits.size > 1000) {
      for (const [storedKey, timestamps] of hits.entries()) {
        if (timestamps.every((ts) => ts <= cutoff)) {
          hits.delete(storedKey);
        }
      }
    }

    return next();
  };
}

module.exports = { createRateLimiter };
