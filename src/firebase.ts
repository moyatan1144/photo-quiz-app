import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

const env = import.meta.env;

export const firebaseConfigured = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID);

/**
 * Google ログインの戻り先。ホーム画面アプリ（iPhone など）は、別のアドレスとのログイン情報のやり取りを
 * 端末が止めるため、アプリと同じアドレス（*.web.app など本番のホスティング）を戻り先にする。
 * ブラウザで開いたときはポップアップで動いているので、これまでどおり（VITE_FIREBASE_AUTH_DOMAIN）
 */
function authDomain(): string | undefined {
  const standalone = typeof window !== 'undefined'
    && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true);
  const host = typeof location !== 'undefined' ? location.hostname : '';
  const pid = env.VITE_FIREBASE_PROJECT_ID;
  if (standalone && pid && (host === `${pid}.web.app` || host === `${pid}.firebaseapp.com`)) return host;
  return env.VITE_FIREBASE_AUTH_DOMAIN;
}

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'missing',
  authDomain: authDomain(),
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'missing',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};
/**
 * 入口：/admin から始まるURLで開いたら教室（管理者・講師）用。
 * 生徒用と別の名前のアプリ枠にするので、ログイン状態も別々に保存される
 * （同じスマホ・同じブラウザで、生徒用と管理用に別のアカウントでログインしておける）
 */
export type Entry = 'student' | 'classroom' | 'owner' | 'trial';
const path = typeof location !== 'undefined' ? location.pathname : '/';
/** /owner=管理者用、/classroom（以前の /admin も）=教室・講師用、それ以外=生徒用 */
/** /trial=体験用（教室とは別。体験会コードで7日間） */
export const ENTRY: Entry = path.startsWith('/owner') ? 'owner'
  : path.startsWith('/classroom') || path.startsWith('/admin') ? 'classroom'
  : path.startsWith('/trial') ? 'trial' : 'student';
// 入口ごとに別の名前のアプリ枠＝ログインも別々（教室用は以前の管理用のログインを引き継ぐ）
export const app = ENTRY === 'owner' ? initializeApp(config, 'owner')
  : ENTRY === 'classroom' ? initializeApp(config, 'staff')
  : ENTRY === 'trial' ? initializeApp(config, 'trial') : initializeApp(config);

export const auth = getAuth(app);
export const db = getFirestore(app);

// ローカル検証用：VITE_EMULATOR=1 でエミュレーターにつなぐ
if (env.VITE_EMULATOR === '1') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
