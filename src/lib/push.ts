import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { app } from '../firebase';
import { addFcmToken } from './db';
import { isStandalone, platform } from './pwa';

export type PushState = 'unsupported' | 'need-install' | 'default' | 'granted' | 'denied';

export async function pushState(): Promise<PushState> {
  if (!('Notification' in window) || !(await isSupported())) {
    // iOS はホーム画面に追加したアプリからでないと通知が使えない
    return platform() === 'ios' && !isStandalone() ? 'need-install' : 'unsupported';
  }
  return Notification.permission as PushState;
}

/** 必ずボタン操作の中で呼ぶ（iOSはユーザー操作が無いと許可ダイアログが出ない） */
export async function enablePush(uid: string): Promise<PushState> {
  const st = await pushState();
  if (st === 'unsupported' || st === 'need-install') return st;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm as PushState;
  const reg = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), {
    vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: reg,
  });
  if (token) await addFcmToken(uid, token);
  return 'granted';
}

/** アプリを開いている間に届いた通知も表示する */
export async function listenForeground() {
  if (!(await isSupported())) return;
  onMessage(getMessaging(app), async (p) => {
    const d = p.data || {};
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification(d.title || p.notification?.title || '一ア当九', {
      body: d.body || p.notification?.body || '',
      icon: '/icon-192.png',
      badge: '/badge-q-96.png',
      tag: d.tag || 'pqa',
      data: { url: d.url || '/' },
    });
  });
}

/** 端末のトークンを再取得して保存（トークンは時々変わるため起動時に更新） */
export async function refreshToken(uid: string) {
  if ((await pushState()) !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const token = await getToken(getMessaging(app), {
      vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: reg,
    });
    if (token) await addFcmToken(uid, token);
  } catch {
    /* noop */
  }
}
