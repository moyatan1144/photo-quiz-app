// 使い方: FIREBASE_SERVICE_ACCOUNT='...' node scripts/set-admin.mjs owner@example.com
// そのアカウントを「管理者」（教室を管理する大元）にする。先に /owner で一度ログインしておく。
import { getAuth } from 'firebase-admin/auth';
import { db } from './admin.mjs';
const email = process.argv[2];
if (!email) { console.error('メールアドレスを指定してください'); process.exit(1); }
let u;
try { u = await getAuth().getUserByEmail(email); }
catch { console.error('先にそのアカウントで一度ログインしてください'); process.exit(1); }
await db.doc(`users/${u.uid}`).set(
  { role: 'owner', classroomId: '', email, displayName: u.displayName || email.split('@')[0] },
  { merge: true },
);
console.log(`${email} を管理者にしました`);
