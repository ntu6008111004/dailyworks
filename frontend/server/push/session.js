import crypto from 'node:crypto';

const TTL_SECONDS = 12 * 60 * 60;
const MIN_SECRET_LENGTH = 32;

// Derived from the VAPID key so production has one secret less to look after.
export function sessionSecret(vapidPrivateKey) {
  return vapidPrivateKey
    ? crypto.createHmac('sha256', vapidPrivateKey).update('worklogs-push-session-v1').digest('hex')
    : '';
}

const signatureOf = (body, secret) => crypto.createHmac('sha256', secret).update(body).digest();

export function signSession(userId, secret, now = Date.now()) {
  if (secret.length < MIN_SECRET_LENGTH) throw new Error('The session secret is too short');
  const body = Buffer.from(JSON.stringify({ sub: String(userId), exp: Math.floor(now / 1000) + TTL_SECONDS })).toString('base64url');
  return `${body}.${signatureOf(body, secret).toString('base64url')}`;
}

// The user ID inside a valid token, or null.
export function verifySession(token, secret, now = Date.now()) {
  const [body, signature, extra] = String(token || '').split('.');
  if (!body || !signature || extra !== undefined || secret.length < MIN_SECRET_LENGTH) return null;
  const actual = Buffer.from(signature, 'base64url');
  const expected = signatureOf(body, secret);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  // Signed by us, so the content is known to be well formed.
  const { sub, exp } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  return exp * 1000 > now ? sub : null;
}
