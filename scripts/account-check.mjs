// アカウントの状態を確かめる（読むだけ。何も書き換えない）
// 使い方: FIREBASE_SERVICE_ACCOUNT='...' node scripts/account-check.mjs メールアドレス
import { getAuth } from 'firebase-admin/auth';
import { db } from './admin.mjs';

const email = (process.argv[2] || '').trim();
if (!email) { console.error('メールアドレスを指定してください'); process.exit(1); }
const mask = (c) => (c ? c.slice(0, 2) + '****' : '(なし)');

let u = null;
try { u = await getAuth().getUserByEmail(email); } catch (e) { console.log('ログイン用アカウント: なし', e.code ?? ''); }
if (u) {
  console.log('ログイン用アカウント: あり');
  console.log('  ログイン方法:', u.providerData.map((p) => p.providerId).join(', ') || '(なし)');
  console.log('  作成:', u.metadata.creationTime, '／最後のログイン:', u.metadata.lastSignInTime);
  const snap = await db.doc(`users/${u.uid}`).get();
  if (!snap.exists) console.log('ユーザー情報（users）: なし → まだコードでの登録が終わっていない');
  else {
    const d = snap.data();
    console.log('ユーザー情報（users）: あり');
    console.log('  立場:', d.role, '／教室ID:', d.classroomId || '(なし)', '／登録に使ったコード:', mask(d.joinCode));
  }
}
const rooms = await db.collection('classrooms').get();
console.log(`教室: ${rooms.size}件`);
for (const r of rooms.docs) {
  const codes = (await db.doc(`classroomCodes/${r.id}`).get()).data() ?? {};
  const line = [];
  for (const role of ['student', 'teacher', 'admin']) {
    const c = codes[role];
    const j = c ? (await db.doc(`joinCodes/${c}`).get()).data() : null;
    line.push(`${role}:${mask(c)} ${j ? (j.role === role && j.classroomId === r.id ? '有効' : '中身が合わない') : '使えない'}`);
  }
  console.log(`  「${r.data().name}」`, line.join(' ／ '));
}
const legacy = await db.doc('secrets/classCode').get();
if (legacy.exists) console.log('以前の教室コード（secrets/classCode）: 残っている（今は使われない）', mask(legacy.data().code));
process.exit(0);
