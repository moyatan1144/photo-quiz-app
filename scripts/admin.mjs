// firebase-admin の初期化（サービスアカウントJSONを環境変数 FIREBASE_SERVICE_ACCOUNT に入れる）
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (process.env.FIRESTORE_EMULATOR_HOST) {
  // ローカル検証用（Firestore エミュレーター）
  initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-pqa' });
} else if (!raw) {
  console.error('FIREBASE_SERVICE_ACCOUNT が未設定です');
  process.exit(1);
} else {
  initializeApp({ credential: cert(JSON.parse(raw)) });
}
export const db = getFirestore();
export const messaging = getMessaging();
