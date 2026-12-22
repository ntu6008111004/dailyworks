// The endpoint is a URL the backend will POST to, and it comes from the
// browser. Only the real push services are accepted, otherwise anyone signed in
// could make this server call addresses inside the office network.
const PUSH_HOSTS = ['fcm.googleapis.com'];
const PUSH_HOST_SUFFIXES = ['.push.services.mozilla.com', '.notify.windows.com', '.push.apple.com'];

function isAllowedEndpoint(value, extraHosts = '') {
  if (typeof value !== 'string' || value.length > 2048) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const extra = String(extraHosts || '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean);
  return PUSH_HOSTS.includes(url.hostname)
    || extra.includes(url.hostname)
    || PUSH_HOST_SUFFIXES.some(suffix => url.hostname.endsWith(suffix));
}

function decodedLength(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+=*$/.test(value)) return 0;
  return Buffer.from(value, 'base64url').length;
}

// Returns the three values we store, or null if the browser sent anything else.
function parseSubscription(value, extraHosts) {
  const endpoint = value?.endpoint;
  const p256dh = value?.keys?.p256dh;
  const auth = value?.keys?.auth;
  if (!isAllowedEndpoint(endpoint, extraHosts)) return null;
  if (decodedLength(p256dh) !== 65 || decodedLength(auth) !== 16) return null;
  return { endpoint, p256dh, auth };
}

module.exports = { isAllowedEndpoint, parseSubscription };
