// ホーム画面追加まわりの判定

export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as any).standalone === true
  );
}

export function platform(): 'ios' | 'android' | 'other' {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'other';
}

/** iOS で Safari 以外（Chrome, LINE内ブラウザ等）だとホーム画面追加できない */
export function isIosNonSafari(): boolean {
  const ua = navigator.userAgent;
  return platform() === 'ios' && /CriOS|FxiOS|EdgiOS|Line\/|Instagram|FBAN/.test(ua);
}

let deferred: any = null;
const listeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  listeners.forEach((l) => l());
});

export const canPromptInstall = () => deferred !== null;
export function onInstallAvailable(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  deferred.prompt();
  const r = await deferred.userChoice;
  deferred = null;
  return r.outcome === 'accepted';
}

export async function registerSW(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}
