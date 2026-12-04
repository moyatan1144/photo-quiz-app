// 使い方: FIREBASE_SERVICE_ACCOUNT='...' node scripts/set-admin.mjs classroom@example.com
import { db } from './admin.mjs';
const email = process.argv[2];
if (!email) { console.error('メールアドレスを指定してください'); process.exit(1); }
const snap = await db.collection('users').where('email', '==', email).get();
if (snap.empty) { console.error('先にそのアカウントで一度ログインしてください'); process.exit(1); }
for (const d of snap.docs) await d.ref.update({ role: 'admin' });
console.log(`${email} を教室アカウント（管理者）にしました`);
