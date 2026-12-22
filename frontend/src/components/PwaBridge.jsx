import { useEffect, useEffectEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { pushService } from '../services/pushService';

// Connects the service worker to the running app: keeps this device's push
// subscription matched to whoever is signed in, and changes page when a
// notification is tapped while the app is already open.
export const PwaBridge = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const userId = user?.ID || user?.id || '';

  const syncPush = useEffectEvent(() => pushService.sync(user));
  useEffect(() => {
    // After the page has loaded, so it never competes with the first screen.
    if (document.readyState === 'complete') {
      syncPush();
      return undefined;
    }
    const onLoad = () => syncPush();
    window.addEventListener('load', onLoad, { once: true });
    return () => window.removeEventListener('load', onLoad);
  }, [userId]);

  const onVisible = useEffectEvent(() => {
    if (!document.hidden) pushService.recheckPermission(user);
  });
  useEffect(() => {
    const listener = () => onVisible();
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  }, []);

  const onWorkerMessage = useEffectEvent((event) => {
    if (event.data?.type !== 'OPEN_URL') return;
    const url = new URL(event.data.url, window.location.origin);
    if (url.origin !== window.location.origin) return;
    event.ports[0]?.postMessage('ok');
    navigate(`${url.pathname}${url.search}`);
  });
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const listener = (event) => onWorkerMessage(event);
    navigator.serviceWorker.addEventListener('message', listener);
    return () => navigator.serviceWorker.removeEventListener('message', listener);
  }, []);

  return null;
};
