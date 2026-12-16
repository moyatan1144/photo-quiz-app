// セキュリティルールの検証（Firestore エミュレーター）
// 事前に（プロジェクト外の作業フォルダで）：npm i @firebase/rules-unit-testing firebase --legacy-peer-deps
// 実行：npx firebase emulators:exec --only firestore --project demo-pqa "node scripts/rules-check.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, addDoc, collection } from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
await env.withSecurityRulesDisabled(async (c) => {
  const f = c.firestore();
  await setDoc(doc(f, 'secrets/classCode'), { code: 'AB12CD' });
  await setDoc(doc(f, 'users/stu'), { role: 'student', displayName: '生徒', score: 50 });
  await setDoc(doc(f, 'users/other'), { role: 'student', displayName: '別の生徒' });
  await setDoc(doc(f, 'users/adm'), { role: 'admin', displayName: '教室' });
  await setDoc(doc(f, 'users/tea'), { role: 'teacher', displayName: '講師' });
  await setDoc(doc(f, 'users/off'), { role: 'disabled', displayName: '停止した講師' });
  await setDoc(doc(f, 'adminAlerts/a1'), { uid: 'stu', kind: 'aborted', read: false });
  await setDoc(doc(f, 'users/stu/sets/s1'), { nextDue: '2026-12-10' });
});
const stu = env.authenticatedContext('stu').firestore();
const adm = env.authenticatedContext('adm').firestore();
const oth = env.authenticatedContext('other').firestore();
const tea = env.authenticatedContext('tea').firestore();
const off = env.authenticatedContext('off').firestore();
const newT = env.authenticatedContext('newteacher').firestore();
const j1 = env.authenticatedContext('join1').firestore();
const j2 = env.authenticatedContext('join2').firestore();
const j3 = env.authenticatedContext('join3').firestore();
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
  ['生徒は使えるモードを変えられない', assertFails(updateDoc(doc(stu, 'users/stu'), { allowedModes: ['exam'] }))],
  ['管理者は使えるモードを許可できる', assertSucceeds(updateDoc(doc(adm, 'users/stu'), { allowedModes: ['daily', 'exam'] }))],
  ['管理者は講師アカウントを作れる', assertSucceeds(setDoc(doc(adm, 'users/t2'), { role: 'teacher', displayName: '新講師' }))],
  ['管理者でも他人を管理者としては作れない', assertFails(setDoc(doc(adm, 'users/t3'), { role: 'admin' }))],
  ['自分で講師として登録はできない', assertFails(setDoc(doc(newT, 'users/newteacher'), { role: 'teacher' }))],
  ['講師は生徒を見られる', assertSucceeds(getDoc(doc(tea, 'users/stu')))],
  ['講師は生徒の問題・習慣データを見られる', assertSucceeds(getDoc(doc(tea, 'users/stu/sets/s1')))],
  ['講師は実施中・記録を見られる', assertSucceeds(getDoc(doc(tea, 'adminAlerts/a1')))],
  ['講師は強度を変えられない', assertFails(updateDoc(doc(tea, 'users/stu'), { intensity: { level: 5 } }))],
  ['講師は問題セットを変えられない', assertFails(updateDoc(doc(tea, 'users/stu/sets/s1'), { nextDue: '2027-01-01' }))],
  ['講師は予定を追加できない', assertFails(addDoc(collection(tea, 'users/stu/events'), { title: 'x' }))],
  ['講師は記録を既読にできない', assertFails(updateDoc(doc(tea, 'adminAlerts/a1'), { read: true }))],
  ['講師は自分を管理者にできない', assertFails(updateDoc(doc(tea, 'users/tea'), { role: 'admin' }))],
  ['停止した講師は生徒を見られない', assertFails(getDoc(doc(off, 'users/stu')))],
  ['教室コードが正しければ生徒として登録できる', assertSucceeds(setDoc(doc(j1, 'users/join1'), { role: 'student', classCode: 'AB12CD', displayName: '新入生' }))],
  ['教室コードが違うと登録できない', assertFails(setDoc(doc(j2, 'users/join2'), { role: 'student', classCode: 'XXXXXX' }))],
  ['教室コードなしでは登録できない', assertFails(setDoc(doc(j3, 'users/join3'), { role: 'student' }))],
  ['生徒は教室コードを読めない', assertFails(getDoc(doc(stu, 'secrets/classCode')))],
  ['講師も教室コードを読めない', assertFails(getDoc(doc(tea, 'secrets/classCode')))],
  ['管理者は教室コードを読める', assertSucceeds(getDoc(doc(adm, 'secrets/classCode')))],
  ['管理者は教室コードを変えられる', assertSucceeds(setDoc(doc(adm, 'secrets/classCode'), { code: 'ZZ99ZZ' }))],
  ['生徒は教室コードを変えられない', assertFails(setDoc(doc(stu, 'secrets/classCode'), { code: 'HACK' }))],
];
let ng = 0;
for (const [name, p] of checks) {
  try { await p; console.log('✅', name); } catch (e) { ng++; console.log('❌', name, e.message); }
}
await env.cleanup();
process.exit(ng ? 1 : 0);
