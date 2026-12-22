function createRateLimiter({ perSecond = 5, perMinute = 60 } = {}) {
  const buckets = new Map();
  return (key) => {
    const now = Date.now();
    const timestamps = (buckets.get(key) || []).filter(timestamp => now - timestamp < 60000);
    const lastSecond = timestamps.filter(timestamp => now - timestamp < 1000);
    if (lastSecond.length >= perSecond || timestamps.length >= perMinute) {
      buckets.set(key, timestamps);
      return false;
    }
    timestamps.push(now);
    buckets.set(key, timestamps);
    if (buckets.size > 5000) {
      for (const [bucketKey, values] of buckets) {
        if (!values.some(timestamp => now - timestamp < 60000)) buckets.delete(bucketKey);
      }
    }
    return true;
  };
}

module.exports = { createRateLimiter };
