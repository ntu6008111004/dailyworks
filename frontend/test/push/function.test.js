import test from 'node:test';
import assert from 'node:assert/strict';
import { createPushFunction } from '../../server/push/index.js';
import { GET, POST } from '../../api/push.js';

const ask = async (handle) => {
  const response = await handle(new Request('https://work.example/api/push/public-key'));
  return [response.status, await response.json()];
};
const keys = { SUPABASE_SERVICE_ROLE_KEY: 'service', VAPID_PUBLIC_KEY: 'public', VAPID_PRIVATE_KEY: 'private' };

test('while settings are missing it says so', async () => {
  const off = [503, { status: 'error', code: 'push_not_configured' }];
  assert.deepEqual(await ask(createPushFunction({})), off);
  assert.deepEqual(await ask(createPushFunction({ VITE_SUPABASE_URL: 'https://db.example' })), off);
  assert.deepEqual(await ask(createPushFunction({ ...keys })), off);
});

test('it works with the database address the website already has', async () => {
  const on = [200, { status: 'success', data: { publicKey: 'public' } }];
  assert.deepEqual(await ask(createPushFunction({ ...keys, VITE_SUPABASE_URL: 'https://db.example' })), on);
  assert.deepEqual(await ask(createPushFunction({ ...keys, SUPABASE_URL: 'https://db.example' })), on);
});

test('the file Vercel runs answers both GET and POST', () => {
  assert.equal(typeof GET, 'function');
  assert.equal(GET, POST);
});
