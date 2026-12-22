// The server's public key travels as base64url text; the browser wants bytes.
export function decodeBase64Url(value) {
  const base64 = String(value).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

// current: the ArrayBuffer an existing subscription was made with. Browsers
// that do not report it get the benefit of the doubt.
export function isSameKey(current, expected) {
  if (!current) return true;
  const left = new Uint8Array(current);
  const right = decodeBase64Url(expected);
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}
