const express = require('express');
const { createRateLimiter } = require('./lib/rateLimiter');
const { createRequireSession } = require('./lib/requireSession');
const { parseSubscription } = require('./lib/pushSubscription');

const TABLE = 'PushSubscriptions';

function createPushRouter({ supabase, sender, env }) {
  const router = express.Router();
  const requireSession = createRequireSession({
    supabase, env, notConfiguredCode: 'push_not_configured', databaseErrorCode: 'database_unavailable',
  });
  const ipLimiter = createRateLimiter({ perSecond: 10, perMinute: 120 });
  const testLimiter = createRateLimiter({ perSecond: 1, perMinute: 10 });

  const fail = (res, status, code) => res.status(status).json({ status: 'error', code });
  const ok = (res, data = {}) => res.json({ status: 'success', data });
  const handle = handler => async (req, res) => {
    try {
      return await handler(req, res);
    } catch (error) {
      console.error('Push API error:', error.message);
      return fail(res, 503, 'database_unavailable');
    }
  };
  const orThrow = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };

  router.use((req, res, next) => {
    if (!sender.configured) return fail(res, 503, 'push_not_configured');
    if (!ipLimiter(`push:${req.ip}`)) return fail(res, 429, 'rate_limit');
    return next();
  });

  router.get('/public-key', (_req, res) => ok(res, { publicKey: sender.publicKey }));

  function saveDevice(userId, subscription, device) {
    return supabase.from(TABLE).upsert({
      Endpoint: subscription.endpoint,
      UserID: String(userId),
      P256dh: subscription.p256dh,
      Auth: subscription.auth,
      Device: device,
      LastSeenAt: new Date().toISOString(),
    }, { onConflict: 'Endpoint' }).then(orThrow);
  }

  // Also called on every app start, so it both adds a device and keeps it fresh.
  router.post('/subscribe', requireSession, handle(async (req, res) => {
    const subscription = parseSubscription(req.body?.subscription, env.PUSH_EXTRA_HOSTS);
    if (!subscription) return fail(res, 400, 'invalid_subscription');
    const device = typeof req.body?.device === 'string' ? req.body.device.slice(0, 80) : '';
    await saveDevice(req.aiUser.ID, subscription, device);
    return ok(res);
  }));

  // No login needed: it runs while signing out, and when the token is already
  // gone. The endpoint is a long random address only this device knows.
  router.post('/unsubscribe', handle(async (req, res) => {
    const endpoint = req.body?.endpoint;
    if (typeof endpoint !== 'string' || !endpoint || endpoint.length > 2048) return fail(res, 400, 'invalid_subscription');
    orThrow(await supabase.from(TABLE).delete().eq('Endpoint', endpoint));
    return ok(res);
  }));

  // The browser replaced the subscription by itself while the app was closed.
  // The service worker has no login token, so the old endpoint is the proof.
  router.post('/rotate', handle(async (req, res) => {
    const subscription = parseSubscription(req.body?.subscription, env.PUSH_EXTRA_HOSTS);
    const oldEndpoint = req.body?.oldEndpoint;
    if (!subscription || typeof oldEndpoint !== 'string') return fail(res, 400, 'invalid_subscription');
    const previous = orThrow(await supabase.from(TABLE).select('UserID, Device').eq('Endpoint', oldEndpoint).maybeSingle());
    if (!previous) return fail(res, 404, 'unknown_device');
    await saveDevice(previous.UserID, subscription, previous.Device);
    if (oldEndpoint !== subscription.endpoint) {
      orThrow(await supabase.from(TABLE).delete().eq('Endpoint', oldEndpoint));
    }
    return ok(res);
  }));

  router.post('/test', requireSession, handle(async (req, res) => {
    if (!testLimiter(`push-test:${req.aiUser.ID}`)) return fail(res, 429, 'rate_limit');
    const row = orThrow(await supabase.from(TABLE)
      .select('Endpoint, UserID, P256dh, Auth')
      .eq('Endpoint', String(req.body?.endpoint || ''))
      .maybeSingle());
    if (!row) return fail(res, 404, 'unknown_device');
    if (String(row.UserID) !== String(req.aiUser.ID)) return fail(res, 403, 'not_your_device');
    const result = await sender.send([{
      row,
      notification: {
        title: 'ทดสอบแจ้งเตือน WorkLogs',
        body: 'เครื่องนี้รับแจ้งเตือนได้แล้ว แม้ปิดแอปอยู่',
        url: '/profile',
        tag: 'push-test',
      },
    }]);
    if (result.sent) return ok(res);
    return result.gone ? fail(res, 410, 'subscription_expired') : fail(res, 502, 'push_service_error');
  }));

  return router;
}

module.exports = { createPushRouter };
