import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

const env = import.meta.env;

export const firebaseConfigured = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID);

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'missing',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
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
export const STAFF_ENTRY = typeof location !== 'undefined' && location.pathname.startsWith('/admin');
export const app = STAFF_ENTRY ? initializeApp(config, 'staff') : initializeApp(config);

export const auth = getAuth(app);
export const db = getFirestore(app);

// ローカル検証用：VITE_EMULATOR=1 でエミュレーターにつなぐ
if (env.VITE_EMULATOR === '1') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

/**
 * 管理者が他の人のアカウントを作る（講師用）。
 * 別のアプリ枠で作るので、管理者自身のログインは切れない。作った uid を返す
 */
export async function createAccountAsAdmin(email: string, password: string, displayName: string): Promise<string> {
  const sub = initializeApp(config, `create-${Date.now()}`);
  try {
    const subAuth = getAuth(sub);
    if (env.VITE_EMULATOR === '1') connectAuthEmulator(subAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const cred = await createUserWithEmailAndPassword(subAuth, email, password);
    await updateProfile(cred.user, { displayName });
    await signOut(subAuth);
    return cred.user.uid;
  } finally {
    await deleteApp(sub);
  }
}
