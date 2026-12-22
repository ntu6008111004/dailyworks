import React from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const push = vi.hoisted(() => ({ status: 'off', calls: [], fail: null }));
vi.mock('../../src/services/pushService', () => {
  const record = (name) => async (user) => { push.calls.push([name, user?.ID]); if (push.fail) throw push.fail; };
  return {
    usePushStatus: () => push.status,
    pushService: { enable: record('enable'), disable: record('disable'), sendTest: record('test'), sync: record('sync'), recheckPermission: record('recheck') },
  };
});
const auth = vi.hoisted(() => ({ user: { ID: '3' } }));
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => auth }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toast }));
const api = vi.hoisted(() => ({ getBriefingById: null }));
vi.mock('../../src/services/api', () => ({ apiService: { getBriefingById: (id) => api.getBriefingById(id) } }));

const UA = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; rv:132.0) Gecko/20100101 Firefox/132.0',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 CriOS/130.0 Mobile/15E148 Safari/604.1',
  oldIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 Version/15.7 Mobile/15E148 Safari/604.1',
};
const device = (userAgent, { installed = false } = {}) => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  vi.stubGlobal('matchMedia', () => ({ matches: installed }));
};
const Where = () => { const { pathname, search } = useLocation(); return <pre>{pathname + search}</pre>; };
const show = (element, path = '/') => render(<MemoryRouter initialEntries={[path]}>{element}<Where /></MemoryRouter>);
const where = () => document.querySelector('pre').textContent;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  Object.assign(push, { status: 'off', calls: [], fail: null });
  auth.user = { ID: '3' };
  toast.success.mockClear();
  toast.error.mockClear();
  device(UA.windows);
});
afterEach(cleanup);

describe('PushSettings', () => {
  const open = async (status) => { push.status = status; const { PushSettings } = await import('../../src/components/PushSettings'); show(<PushSettings />); };

  test('has an on button, and off + test buttons once it is on', async () => {
    await open('off');
    fireEvent.click(screen.getByRole('button', { name: 'เปิดแจ้งเตือน' }));
    expect(screen.getByRole('button').textContent).toMatch(/1 นาที/);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('เปิดแจ้งเตือนบนเครื่องนี้แล้ว'));
    cleanup();
    await open('on');
    fireEvent.click(screen.getByRole('button', { name: 'ส่งทดสอบ' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('ส่งแล้ว รอแจ้งเตือนสักครู่'));
    fireEvent.click(screen.getByRole('button', { name: 'ปิดแจ้งเตือน' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('ปิดแจ้งเตือนบนเครื่องนี้แล้ว'));
    expect(push.calls.map(([name]) => name)).toEqual(['enable', 'test', 'disable']);
  });

  test('shows why something failed', async () => {
    push.fail = new Error('เซิร์ฟเวอร์ไม่รู้จักเครื่องนี้');
    await open('on');
    fireEvent.click(screen.getByRole('button', { name: 'ส่งทดสอบ' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('เซิร์ฟเวอร์ไม่รู้จักเครื่องนี้', expect.anything()));
  });

  test.each([['ios', UA.iphone, 'การตั้งค่า'], ['android', UA.android, 'ข้อมูลแอป'], ['desktop', UA.windows, 'โหลดหน้าใหม่']])('explains how to unblock on %s', async (_name, agent, text) => {
    device(agent);
    await open('denied');
    expect(screen.getByRole('list').textContent).toContain(text);
  });

  test('an iPhone outside the app is sent to the install steps, other browsers get a hint', async () => {
    device(UA.iphone);
    await open('unsupported');
    expect(screen.getByRole('link', { name: 'ดูวิธีติดตั้ง' }).getAttribute('href')).toBe('/install');
    cleanup();
    device(UA.windows);
    await open('unsupported');
    expect(screen.getByRole('status').textContent).toMatch(/Chrome หรือ Edge/);
  });
});

describe('NotificationPermissionModal', () => {
  const open = async () => {
    vi.useFakeTimers();
    const { NotificationPermissionModal } = await import('../../src/components/NotificationPermissionModal');
    show(<NotificationPermissionModal />);
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => vi.advanceTimersByTime(1600));
    vi.useRealTimers();
  };

  test('offers once and turns notifications on', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'เปิดแจ้งเตือน' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast.success).toHaveBeenCalled();
    cleanup();
    await open();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('says where to find it later when it fails, and can be put off', async () => {
    push.fail = new Error('ไม่สำเร็จ');
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'เปิดแจ้งเตือน' }));
    await waitFor(() => expect(toast.error.mock.calls[0][0]).toMatch(/ไม่สำเร็จ .*บัญชีของฉัน/));
    cleanup();
    localStorage.clear();
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'ไว้ก่อน' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('installing', () => {
  const load = async () => {
    vi.resetModules();
    return { ...(await import('../../src/services/pwaInstall')), ...(await import('../../src/components/InstallBanner')), ...(await import('../../src/views/Install')) };
  };
  const offerInstall = (outcome) => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn(async () => {}), userChoice: Promise.resolve({ outcome }) });
    act(() => { window.dispatchEvent(event); });
    return event;
  };

  test('Android installs with one button', async () => {
    device(UA.android);
    const { Install, promptInstall } = await load();
    show(<Install />, '/install');
    expect(screen.getByText(/ติดตั้งแอป” หรือ/)).toBeTruthy();
    await promptInstall();
    const refused = offerInstall('dismissed');
    expect(refused.defaultPrevented).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'ติดตั้งแอป' })); });
    expect(refused.prompt).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'ติดตั้งแอป' })).toBeNull();
    offerInstall('accepted');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'ติดตั้งแอป' })); });
    act(() => { window.dispatchEvent(new Event('appinstalled')); });
    expect(screen.getByText(/ติดตั้งแล้ว เปิดจากไอคอน/)).toBeTruthy();
  });

  test.each([
    ['iPhone', UA.iphone, /ที่แถบของ Safari/],
    ['iPhone with Chrome', UA.iphoneChrome, /ข้างที่อยู่เว็บของ Chrome/],
    ['iPhone too old', UA.oldIphone, /เก่ากว่า 16.4/],
    ['Mac', UA.mac, /เพิ่มไปยัง Dock/],
    ['Firefox', UA.firefox, /Firefox บนคอม/],
    ['Windows', UA.windows, /ท้ายช่องที่อยู่เว็บ/],
  ])('%s sees its own steps', async (_name, agent, text) => {
    device(agent);
    const { Install } = await load();
    show(<Install />, '/install');
    expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    // An iPhone browser cannot receive notifications, so it does not offer them.
    expect(screen.queryByRole('heading', { name: 'การแจ้งเตือน' }) === null).toBe(agent.includes('iPhone'));
  });

  test('opens without signing in, and comes back after signing in', async () => {
    auth.user = null;
    const { Install } = await load();
    show(<Install />, '/install');
    expect(screen.getByText('ไปหน้าเข้าสู่ระบบ')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'เข้าสู่ระบบ' }));
    expect(where()).toBe('/login');
  });

  test('inside the installed app it is about notifications', async () => {
    device(UA.android, { installed: true });
    const { Install } = await load();
    show(<Install />, '/install');
    expect(screen.getByText(/กำลังใช้งานจากแอป/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'เปิดแจ้งเตือน' })).toBeTruthy();
  });

  test('LINE and Facebook lead out to the real browser, with a copy button as backup', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const agents = { line: `${UA.iphone} Line/14.17.0`, facebookAndroid: `${UA.android} [FB_IAB/FB4A;FBAV/480]`, facebookIos: `${UA.iphone} [FBAN/FBIOS]` };
    const links = {};
    for (const [name, agent] of Object.entries(agents)) {
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: agent });
      const { Install } = await load();
      show(<Install />, '/install');
      links[name] = screen.queryByRole('link', { name: /^เปิดใน/ })?.getAttribute('href') || '';
      expect(screen.queryByText('การแจ้งเตือน')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /คัดลอกลิงก์/ }));
      cleanup();
    }
    expect(links.line).toMatch(/openExternalBrowser=1$/);
    expect(links.facebookAndroid).toMatch(/^intent:/);
    expect(links.facebookIos).toBe('');
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(3));
    writeText.mockRejectedValue(new Error('blocked'));
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: UA.windows });
    const { Install } = await load();
    show(<Install />, '/install');
    fireEvent.click(screen.getByRole('button', { name: 'คัดลอกลิงก์ติดตั้ง' }));
    await waitFor(() => expect(toast.error.mock.calls[0][0]).toMatch(/install\?openExternalBrowser=1/));
  });

  test('the banner invites phones only, and stays closed for 14 days', async () => {
    const day = 24 * 60 * 60 * 1000;
    device(UA.windows);
    let { InstallBanner } = await load();
    show(<InstallBanner />);
    expect(screen.queryByRole('complementary')).toBeNull();
    cleanup();

    device(UA.iphone);
    const kit = await load();
    ({ InstallBanner } = kit);
    show(<InstallBanner />);
    expect(screen.getByRole('link', { name: 'ติดตั้ง' }).getAttribute('href')).toBe('/install');
    fireEvent.click(screen.getByRole('button', { name: /14 วัน/ }));
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(kit.isInstallBannerHidden(Date.now() + 13.9 * day)).toBe(true);
    expect(kit.isInstallBannerHidden(Date.now() + 14.1 * day)).toBe(false);
    cleanup();
    show(<InstallBanner />);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  test('on Android the banner itself installs, and never returns once installed', async () => {
    device(UA.android);
    const { InstallBanner, isInstallBannerHidden } = await load();
    show(<InstallBanner />);
    const offer = offerInstall('accepted');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'ติดตั้ง' })); });
    expect(offer.prompt).toHaveBeenCalled();
    act(() => { window.dispatchEvent(new Event('appinstalled')); });
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(isInstallBannerHidden(Date.now() + 1e12)).toBe(true);
  });

  test('blocked storage only means the banner may ask again', async () => {
    const { hideInstallBanner, isInstallBannerHidden } = await load();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    hideInstallBanner();
    expect(isInstallBannerHidden()).toBe(false);
  });
});

describe('PwaBridge', () => {
  const start = async () => {
    const worker = new EventTarget();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: worker });
    const { PwaBridge } = await import('../../src/components/PwaBridge');
    return { worker, view: show(<PwaBridge />, '/tasks') };
  };
  const send = (worker, data, ports = []) => act(() => { worker.dispatchEvent(Object.assign(new Event('message'), { data, ports })); });

  test('changes page for a tapped notification, and ignores anything else', async () => {
    const { worker } = await start();
    const port = { postMessage: vi.fn() };
    send(worker, { type: 'SOMETHING' });
    send(worker, null);
    send(worker, { type: 'OPEN_URL', url: 'https://evil.example/' });
    expect(where()).toBe('/tasks');
    send(worker, { type: 'OPEN_URL', url: 'https://work.example/briefing?open=1' }, [port]);
    expect(where()).toBe('/briefing?open=1');
    expect(port.postMessage).toHaveBeenCalled();
    send(worker, { type: 'OPEN_URL', url: '/reports/r1' });
    expect(where()).toBe('/reports/r1');
  });

  test('matches the subscription to whoever is signed in, after the page has loaded', async () => {
    const state = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    const { view } = await start();
    expect(push.calls).toEqual([]);
    act(() => { window.dispatchEvent(new Event('load')); });
    expect(push.calls).toEqual([['sync', '3']]);
    view.unmount();
    state.mockReturnValue('complete');
    auth.user = { id: '4' };
    await start();
    cleanup();
    auth.user = null;
    await start();
    expect(push.calls.length).toBe(3);
  });

  test('looks at the permission again when the app comes back to the front', async () => {
    await start();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(push.calls.filter(([name]) => name === 'recheck').length).toBe(1);
  });

  test('does nothing where service workers do not exist', async () => {
    delete navigator.serviceWorker;
    const { PwaBridge } = await import('../../src/components/PwaBridge');
    show(<PwaBridge />);
    expect(where()).toBe('/');
  });
});

describe('useBriefingLink', () => {
  const start = async (props, path = '/briefing?open=b1') => {
    const { useBriefingLink } = await import('../../src/hooks/useBriefingLink');
    const onOpen = vi.fn();
    const Page = (own) => { useBriefingLink({ ready: true, briefings: [], canOpen: () => true, onOpen, ...own }); return null; };
    const view = show(<Page {...props} />, path);
    return { onOpen, view };
  };

  test('opens the briefing already on screen and cleans the address', async () => {
    const { onOpen } = await start({ briefings: [{ ID: 'b1' }] });
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith({ ID: 'b1' }));
    expect(where()).toBe('/briefing');
  });

  test('fetches a brand-new one, and refuses one that is missing or not allowed', async () => {
    api.getBriefingById = async (id) => ({ ID: id });
    const { onOpen } = await start({});
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith({ ID: 'b1' }));
    cleanup();
    const refused = await start({ canOpen: () => false });
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    cleanup();
    api.getBriefingById = async () => { throw new Error('not found'); };
    await start({});
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(refused.onOpen).not.toHaveBeenCalled();
  });

  test('waits for the page, and drops the answer if the page was left', async () => {
    expect((await start({ ready: false })).onOpen).not.toHaveBeenCalled();
    expect(where()).toBe('/briefing?open=b1');
    cleanup();
    let answer;
    api.getBriefingById = () => new Promise((resolve) => { answer = resolve; });
    const { onOpen, view } = await start({});
    view.unmount();
    await act(async () => { answer({ ID: 'b1' }); });
    expect(onOpen).not.toHaveBeenCalled();
  });
});
