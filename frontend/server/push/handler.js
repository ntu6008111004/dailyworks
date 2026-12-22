import { createRateLimiter } from './rateLimiter.js';
import { sessionSecret, signSession, verifySession } from './session.js';
import { parseSubscription } from './subscription.js';

const DEVICES = 'PushSubscriptions';

const answer = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const ok = (data = {}) => answer(200, { status: 'success', data });
const fail = (status, code) => answer(status, { status: 'error', code });

const orThrow = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const isText = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max;

// The /api/push endpoints, as a function from Request to Response.
export function createPushHandler({ supabase, sender, queue, env }) {
  const secret = sessionSecret(env.VAPID_PRIVATE_KEY);
  // Generous: a whole office shares one address and opens the app at 8:30.
  const ipLimiter = createRateLimiter({ perSecond: 30, perMinute: 600 });
  const signInLimiter = createRateLimiter({ perSecond: 3, perMinute: 20 });
  const testLimiter = createRateLimiter({ perSecond: 1, perMinute: 10 });

  const saveDevice = async (userId, subscription, device) => orThrow(await supabase.from(DEVICES).upsert({
    Endpoint: subscription.endpoint,
    UserID: String(userId),
    P256dh: subscription.p256dh,
    Auth: subscription.auth,
    Device: device,
    LastSeenAt: new Date().toISOString(),
  }, { onConflict: 'Endpoint' }));

  // Reads the account on every request, so a deleted user stops at once.
  const signedIn = (route) => async (context) => {
    const token = (context.request.headers.get('authorization') || '').replace(/^Bearer /, '');
    const userId = verifySession(token, secret);
    const user = userId && orThrow(await supabase.from('Users').select('ID').eq('ID', userId).maybeSingle());
    return user ? route({ ...context, userId: String(user.ID) }) : fail(401, 'session_required');
  };

  // The database calls /drain once per change and does not call again if that
  // one was lost. Opening the app picks up whatever was left behind.
  async function sendLeftovers() {
    try {
      const waiting = orThrow(await supabase.from('PushOutbox').select('ID').limit(1));
      if (waiting.length) await queue.drain();
    } catch (error) {
      console.error('Push leftovers:', error.message);
    }
  }

  const routes = {
    'GET public-key': async () => ok({ publicKey: sender.publicKey }),

    'POST session': async ({ body, ip }) => {
      const { username, password } = body;
      if (!isText(username, 100) || !isText(password, 512)) return fail(400, 'invalid_credentials');
      if (!signInLimiter(`${ip}:${username}`)) return fail(429, 'rate_limit');
      const user = orThrow(await supabase.from('Users').select('ID')
        .eq('Username', username.trim()).eq('Password', password).maybeSingle());
      return user ? ok({ token: signSession(user.ID, secret) }) : fail(401, 'invalid_credentials');
    },

    // Also called on every app start, so it both adds a device and keeps it fresh.
    'POST subscribe': signedIn(async ({ body, userId }) => {
      const subscription = parseSubscription(body.subscription, env.PUSH_EXTRA_HOSTS);
      if (!subscription) return fail(400, 'invalid_subscription');
      await saveDevice(userId, subscription, isText(body.device, 200) ? body.device.slice(0, 80) : '');
      await sendLeftovers();
      return ok();
    }),

    // No login needed: it runs while signing out, and when the token is already
    // gone. The endpoint is a long random address only this device knows.
    'POST unsubscribe': async ({ body }) => {
      if (!isText(body.endpoint, 2048)) return fail(400, 'invalid_subscription');
      orThrow(await supabase.from(DEVICES).delete().eq('Endpoint', body.endpoint));
      return ok();
    },

    // The browser replaced the subscription by itself while the app was closed.
    // The service worker has no login token, so the old endpoint is the proof.
    'POST rotate': async ({ body }) => {
      const { oldEndpoint } = body;
      const subscription = parseSubscription(body.subscription, env.PUSH_EXTRA_HOSTS);
      if (!subscription || !isText(oldEndpoint, 2048)) return fail(400, 'invalid_subscription');
      const previous = orThrow(await supabase.from(DEVICES).select('UserID, Device').eq('Endpoint', oldEndpoint).maybeSingle());
      if (!previous) return fail(404, 'unknown_device');
      await saveDevice(previous.UserID, subscription, previous.Device);
      if (oldEndpoint !== subscription.endpoint) {
        orThrow(await supabase.from(DEVICES).delete().eq('Endpoint', oldEndpoint));
      }
      return ok();
    },

    'POST test': signedIn(async ({ body, userId }) => {
      if (!testLimiter(userId)) return fail(429, 'rate_limit');
      const row = orThrow(await supabase.from(DEVICES).select('Endpoint, UserID, P256dh, Auth')
        .eq('Endpoint', String(body.endpoint || '')).maybeSingle());
      if (!row) return fail(404, 'unknown_device');
      if (String(row.UserID) !== userId) return fail(403, 'not_your_device');
      const result = await sender.send([{
        row,
        notification: {
          title: 'ทดสอบแจ้งเตือน WorkLogs',
          body: 'เครื่องนี้รับแจ้งเตือนได้แล้ว แม้ปิดแอปอยู่',
          url: '/profile',
          tag: 'push-test',
        },
      }]);
      if (result.sent) return ok();
      return result.gone ? fail(410, 'subscription_expired') : fail(502, 'push_service_error');
    }),

    // Called by the database (20261222_web_push_vercel.sql). It takes no input
    // and only sends what is already queued, so it needs no secret.
    'POST drain': async () => {
      await queue.drain();
      return ok();
    },
  };

  return async function handle(request) {
    const url = new URL(request.url);
    // vercel.json rewrites /api/push/<action> to this one function.
    const action = url.searchParams.get('action') || url.pathname.split('/').pop();
    const route = routes[`${request.method} ${action}`];
    if (!route) return fail(404, 'not_found');
    if (!sender.configured) return fail(503, 'push_not_configured');
    const ip = request.headers.get('x-real-ip') || '';
    if (action !== 'drain' && !ipLimiter(ip)) return fail(429, 'rate_limit');
    const body = request.method === 'POST' ? await request.json().catch(() => null) : null;
    try {
      return await route({ request, ip, body: body || {} });
    } catch (error) {
      console.error('Push API error:', error.message);
      return fail(503, 'database_unavailable');
    }
  };
}
