// Fixed-window attempt limiter. Expired entries are swept at most once per window
// so keys that never come back don't stay in memory forever.
export const createRateLimiter = ({ windowMs, max, now = Date.now }) => {
  const attempts = new Map(); // key -> { count, resetAt }
  let nextSweepAt = 0;
  const sweep = (t) => {
    if (t < nextSweepAt) return;
    nextSweepAt = t + windowMs;
    for (const [key, entry] of attempts) {
      if (entry.resetAt < t) attempts.delete(key);
    }
  };
  return {
    check(key) {
      const t = now();
      sweep(t);
      const cur = attempts.get(key);
      if (!cur || cur.resetAt < t) {
        attempts.set(key, { count: 1, resetAt: t + windowMs });
        return true;
      }
      if (cur.count >= max) return false;
      cur.count++;
      return true;
    },
    clear: (key) => attempts.delete(key),
    clearPrefix(prefix) {
      for (const key of attempts.keys()) {
        if (key.startsWith(prefix)) attempts.delete(key);
      }
    },
    get size() {
      return attempts.size;
    },
  };
};
