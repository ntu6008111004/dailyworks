import { useSyncExternalStore } from 'react';

// Chrome and Edge announce "this site can be installed" once, early, and maybe
// before the /install page is even loaded. main.jsx imports this file first so
// the offer is kept until the user presses our own button.
let offer = null;
let state = { canPrompt: false, justInstalled: false };

const BANNER_KEY = 'dw_install_banner_hidden_until';
const BANNER_PAUSE_MS = 14 * 24 * 60 * 60 * 1000;

export function hideInstallBanner(until = Date.now() + BANNER_PAUSE_MS) {
  try { localStorage.setItem(BANNER_KEY, String(until)); } catch { /* storage may be disabled */ }
}

export function isInstallBannerHidden(now = Date.now()) {
  try { return Number(localStorage.getItem(BANNER_KEY)) > now; } catch { return false; }
}
const listeners = new Set();

function setState(next) {
  state = next;
  listeners.forEach((listener) => listener());
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offer = event;
  setState({ canPrompt: true, justInstalled: false });
});
window.addEventListener('appinstalled', () => {
  offer = null;
  // Opening the website on a phone that has the app should not offer it again.
  hideInstallBanner(Number.MAX_SAFE_INTEGER);
  setState({ canPrompt: false, justInstalled: true });
});

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useInstallState = () => useSyncExternalStore(subscribe, () => state);

export async function promptInstall() {
  if (!offer) return;
  const event = offer;
  // The browser accepts one prompt() per offer and sends a new offer later.
  offer = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome !== 'accepted') setState({ ...state, canPrompt: false });
}
