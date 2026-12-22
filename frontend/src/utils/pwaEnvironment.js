// Works out what kind of device and browser the page is open in, so /install
// can show the steps for that device only. Everything takes the user agent as
// an argument to stay testable.

const IN_APP_BROWSERS = [
  { id: 'line', name: 'LINE', pattern: /\bLine\//i },
  { id: 'messenger', name: 'Messenger', pattern: /MessengerForiOS|Orca-Android|MESSENGER/i },
  { id: 'facebook', name: 'Facebook', pattern: /FBAN|FBAV|FB_IAB|FBIOS/i },
  { id: 'instagram', name: 'Instagram', pattern: /Instagram/i },
  { id: 'tiktok', name: 'TikTok', pattern: /musical_ly|BytedanceWebview|TikTok/i },
];

export function detectInAppBrowser(userAgent) {
  const match = IN_APP_BROWSERS.find(({ pattern }) => pattern.test(userAgent || ''));
  return match ? { id: match.id, name: match.name } : null;
}

// iPads ask for the desktop site and call themselves a Mac; a Mac has no
// touch screen.
export function detectPlatform(userAgent, maxTouchPoints = 0) {
  const agent = userAgent || '';
  if (/iPhone|iPad|iPod/i.test(agent)) return 'ios';
  if (/Macintosh/i.test(agent) && maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(agent)) return 'android';
  return 'desktop';
}

// null when the user agent does not say.
export function getIosVersion(userAgent) {
  const agent = userAgent || '';
  const match = agent.match(/\bOS (\d+)[_.](\d+)/) || agent.match(/\bVersion\/(\d+)\.(\d+)/);
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : null;
}

export function iosSupportsPush(userAgent) {
  const version = getIosVersion(userAgent);
  if (!version) return true;
  return version.major > 16 || (version.major === 16 && version.minor >= 4);
}

export function detectBrowser(userAgent) {
  const agent = userAgent || '';
  if (/Edg(A|iOS)?\//.test(agent)) return 'Edge';
  if (/SamsungBrowser\//.test(agent)) return 'Samsung Internet';
  if (/Firefox\/|FxiOS\//.test(agent)) return 'Firefox';
  if (/Chrome\/|CriOS\//.test(agent)) return 'Chrome';
  if (/Safari\//.test(agent)) return 'Safari';
  return 'เบราว์เซอร์';
}

// The link that leaves the in-app browser. LINE follows its own query
// parameter on both systems; other Android apps follow an intent link. On an
// iPhone the remaining apps offer no way out by link, only through their menu.
export function getExternalBrowserUrl(href, { platform, inApp }) {
  const url = new URL(href);
  if (inApp?.id === 'line') {
    url.searchParams.set('openExternalBrowser', '1');
    return url.href;
  }
  if (inApp && platform === 'android') {
    const fallback = encodeURIComponent(url.href);
    return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.slice(0, -1)};`
      + `package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  }
  return '';
}

// The permanent address behind the printed QR code. LINE's parameter makes a
// link opened from a LINE chat or its scanner use the real browser straight
// away; everywhere else it does nothing. It names no version, so it never has
// to be printed again.
export function getInstallLink(origin) {
  return `${origin}/install?openExternalBrowser=1`;
}

export function readEnvironment(win = window) {
  const { userAgent, maxTouchPoints } = win.navigator;
  const platform = detectPlatform(userAgent, maxTouchPoints);
  return {
    platform,
    browser: detectBrowser(userAgent),
    inApp: detectInAppBrowser(userAgent),
    standalone: win.navigator.standalone === true
      || Boolean(win.matchMedia?.('(display-mode: standalone)').matches),
    iosPushReady: platform !== 'ios' || iosSupportsPush(userAgent),
  };
}
