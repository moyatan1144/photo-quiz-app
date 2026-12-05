// セキュリティルールの検証（Firestore エミュレーター）
// 事前に（プロジェクト外の作業フォルダで）：npm i @firebase/rules-unit-testing firebase --legacy-peer-deps
// 実行：npx firebase emulators:exec --only firestore --project demo-pqa "node scripts/rules-check.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, addDoc, collection } from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
await env.withSecurityRulesDisabled(async (c) => {
  const f = c.firestore();
  await setDoc(doc(f, 'users/stu'), { role: 'student', displayName: '生徒', score: 50 });
  await setDoc(doc(f, 'users/other'), { role: 'student', displayName: '別の生徒' });
  await setDoc(doc(f, 'users/adm'), { role: 'admin', displayName: '教室' });
  await setDoc(doc(f, 'users/stu/sets/s1'), { nextDue: '2026-12-10' });
});
const stu = env.authenticatedContext('stu').firestore();
const adm = env.authenticatedContext('adm').firestore();
const oth = env.authenticatedContext('other').firestore();
const checks = [
  ['生徒は通知時刻を変えられる', assertSucceeds(updateDoc(doc(stu, 'users/stu'), { notifyHours: [8] }))],
  ['生徒は自分を管理者にできない', assertFails(updateDoc(doc(stu, 'users/stu'), { role: 'admin' }))],
  ['生徒は強度を変えられない', assertFails(updateDoc(doc(stu, 'users/stu'), { intensity: { level: 1 } }))],
  ['生徒はスコアを変えられない', assertFails(updateDoc(doc(stu, 'users/stu'), { score: 100 }))],
  ['生徒は習慣データを書けない', assertFails(setDoc(doc(stu, 'users/stu/daily/2026-12-09'), { score: 100 }))],
  ['生徒は習慣データを読める', assertSucceeds(getDoc(doc(stu, 'users/stu/daily/2026-12-09')))],
  ['生徒は予定を追加できる', assertSucceeds(addDoc(collection(stu, 'users/stu/events'), { title: '期末' }))],
  ['他の生徒のデータは読めない', assertFails(getDoc(doc(oth, 'users/stu/sets/s1')))],
  ['管理者は強度を変えられる', assertSucceeds(updateDoc(doc(adm, 'users/stu'), { intensity: { level: 4 } }))],
  ['管理者は問題セットの日付を引き直せる', assertSucceeds(updateDoc(doc(adm, 'users/stu/sets/s1'), { nextDue: '2026-12-12' }))],
  ['管理者は予定を追加できる', assertSucceeds(addDoc(collection(adm, 'users/stu/events'), { title: '入試' }))],
  ['管理者は強度の履歴を残せる', assertSucceeds(addDoc(collection(adm, 'users/stu/intensityLog'), { level: 4 }))],
  ['生徒は強度の履歴を書けない', assertFails(addDoc(collection(stu, 'users/stu/intensityLog'), { level: 1 }))],
];
let ng = 0;
for (const [name, p] of checks) {
  try { await p; console.log('✅', name); } catch (e) { ng++; console.log('❌', name, e.message); }
}
await env.cleanup();
process.exit(ng ? 1 : 0);
