import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UpdateNotifier } from '../../src/components/UpdateNotifier';

// This build is 1000 (vitest.config.js).
const deployed = (body, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })));
const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const MINUTE = 60 * 1000;
let replace;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  replace = vi.fn();
  vi.stubGlobal('location', { href: 'https://work.example/briefing', replace });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const bar = () => screen.queryByRole('status');

test('a redeploy is offered as a bar and never loads by itself', async () => {
  deployed({ lastUpdated: 2000, changelog: ['ของใหม่'] });
  render(<UpdateNotifier />);
  expect(bar()).toBeNull();
  await wait(6000);
  expect(bar().textContent).toMatch(/มีเวอร์ชันใหม่.*ของใหม่/);
  await wait(3 * 60 * MINUTE);
  expect(replace).not.toHaveBeenCalled();
});

test('pressing update clears caches, keeps the service worker and loads the new version once', async () => {
  const unregister = vi.fn();
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ unregister }) } });
  const remove = vi.fn(async () => true);
  vi.stubGlobal('caches', { keys: async () => ['old'], delete: remove });
  deployed({ timestamp: 2000 });
  render(<UpdateNotifier />);
  await wait(6000);
  const button = screen.getByRole('button', { name: 'อัปเดต' });
  await act(async () => { button.click(); button.click(); });
  expect(remove).toHaveBeenCalledExactlyOnceWith('old');
  expect(replace).toHaveBeenCalledExactlyOnceWith('https://work.example/briefing?v=2000');
  expect(unregister).not.toHaveBeenCalled();
  cleanup();
  render(<UpdateNotifier />);
  await wait(6000);
  expect(bar()).toBeNull();
});

test('a broken cache or blocked storage does not stop the update', async () => {
  vi.stubGlobal('caches', { keys: async () => { throw new Error('broken'); } });
  deployed({ lastUpdated: 'soon-2000' });
  render(<UpdateNotifier />);
  await wait(6000);
  expect(bar()).toBeNull();
  deployed({ lastUpdated: 8.64e15 + 1 });
  const local = vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => { throw new Error('blocked'); });
  await wait(31 * MINUTE);
  local.mockRestore();
  expect(bar()).not.toBeNull();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('blocked'); });
  await act(async () => { fireEvent.click(screen.getByRole('button')); });
  expect(replace).toHaveBeenCalled();
});

test('works in a browser without cache storage', async () => {
  vi.stubGlobal('caches', undefined);
  delete window.caches;
  deployed({ lastUpdated: 2000, changelog: ['ก'] });
  render(<UpdateNotifier />);
  await wait(6000);
  await act(async () => { fireEvent.click(screen.getByRole('button')); });
  expect(replace).toHaveBeenCalled();
});

test('the same build, a failed check or no connection show nothing', async () => {
  deployed({ lastUpdated: 1000 });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => { throw new Error('blocked'); });
  render(<UpdateNotifier />);
  await wait(6000);
  deployed({}, false);
  await wait(31 * MINUTE);
  deployed({});
  await wait(31 * MINUTE);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
  await wait(31 * MINUTE);
  expect(bar()).toBeNull();
});

test('an unreadable date is not shown as nonsense', async () => {
  deployed({ lastUpdated: 8.64e15 + 1000, changelog: ['ก'] });
  render(<UpdateNotifier />);
  await wait(6000);
  expect(bar().textContent).toContain('เพิ่งเผยแพร่');
});

test('checks again when the app is resumed, but not on every glance', async () => {
  deployed({ lastUpdated: 1000 });
  render(<UpdateNotifier />);
  await wait(6000);
  window.dispatchEvent(new Event('focus'));
  await wait(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  await wait(22 * MINUTE);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  await wait(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  await wait(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  // The half-hourly check falls 8 minutes after this one and is skipped.
  await wait(9 * MINUTE);
  window.dispatchEvent(new Event('focus'));
  await wait(1);
  expect(fetch).toHaveBeenCalledTimes(2);
});
