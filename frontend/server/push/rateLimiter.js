// Counted per running instance, so it slows a hammering client down rather
// than enforcing an exact limit.
export function createRateLimiter({ perSecond, perMinute }) {
  const buckets = new Map();
  return (key) => {
    const now = Date.now();
    const recent = (buckets.get(key) || []).filter((time) => now - time < 60000);
    const allowed = recent.length < perMinute && recent.filter((time) => now - time < 1000).length < perSecond;
    if (allowed) recent.push(now);
    buckets.set(key, recent);
    if (buckets.size > 5000) {
      for (const [other, times] of buckets) {
        if (!times.some((time) => now - time < 60000)) buckets.delete(other);
      }
    }
    return allowed;
  };
}
