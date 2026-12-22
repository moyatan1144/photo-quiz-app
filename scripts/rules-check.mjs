// セキュリティルールの検証（Firestore エミュレーター）
// 事前に（プロジェクト外の作業フォルダで）：npm i @firebase/rules-unit-testing firebase --legacy-peer-deps
// 実行：npx firebase emulators:exec --only firestore --project demo-pqa "node scripts/rules-check.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, getDocs, addDoc, collection, query, where } from 'firebase/firestore';

const env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
await env.withSecurityRulesDisabled(async (c) => {
  const f = c.firestore();
  const put = (p, d) => setDoc(doc(f, p), d);
  await put('users/own', { role: 'owner', displayName: '管理者' });
  await put('users/legacy', { role: 'admin', displayName: '以前の教室アカウント' });
  await put('users/roomA', { role: 'admin', classroomId: 'A', displayName: '教室A' });
  await put('users/teaA', { role: 'teacher', classroomId: 'A', displayName: '講師A' });
  await put('users/offA', { role: 'disabled', classroomId: 'A', displayName: '停止した講師A' });
  await put('users/stuA', { role: 'student', classroomId: 'A', displayName: '生徒A', score: 50 });
  await put('users/stuA/sets/s1', { nextDue: '2026-12-10' });
  await put('users/roomB', { role: 'admin', classroomId: 'B', displayName: '教室B' });
  await put('users/stuB', { role: 'student', classroomId: 'B', displayName: '生徒B' });
  await put('users/stuB/sets/s1', { nextDue: '2026-12-10' });
  await put('classrooms/A', { name: '教室A' });
  await put('classrooms/B', { name: '教室B' });
  await put('classroomCodes/A', { admin: 'ADMAAA', teacher: 'TEAAAA', student: 'STUAAA' });
  await put('classroomCodes/B', { admin: 'ADMBBB', teacher: 'TEABBB', student: 'STUBBB' });
  await put('joinCodes/ADMAAA', { classroomId: 'A', role: 'admin' });
  await put('joinCodes/TEAAAA', { classroomId: 'A', role: 'teacher' });
  await put('joinCodes/STUAAA', { classroomId: 'A', role: 'student' });
  await put('adminAlerts/a1', { uid: 'stuA', kind: 'aborted', read: false, classroomId: 'A' });
  await put('adminAlerts/b1', { uid: 'stuB', kind: 'aborted', read: false, classroomId: 'B' });
  await put('presence/stuA', { uid: 'stuA', classroomId: 'A', heartbeat: 1 });
  await put('presence/stuB', { uid: 'stuB', classroomId: 'B', heartbeat: 1 });
});
const as = (uid) => env.authenticatedContext(uid).firestore();
const [own, legacy, roomA, teaA, offA, stuA] = ['own', 'legacy', 'roomA', 'teaA', 'offA', 'stuA'].map(as);
const usersOf = (f, cid) => getDocs(query(collection(f, 'users'), where('classroomId', '==', cid)));
const join = (uid, d) => setDoc(doc(as(uid), `users/${uid}`), { displayName: uid, ...d });

const checks = [
  // 生徒
  ['生徒は通知時刻を変えられる', () => assertSucceeds(updateDoc(doc(stuA, 'users/stuA'), { notifyHours: [8] }))],
  ['生徒は立場を変えられない', () => assertFails(updateDoc(doc(stuA, 'users/stuA'), { role: 'admin' }))],
  ['生徒は所属の教室を変えられない', () => assertFails(updateDoc(doc(stuA, 'users/stuA'), { classroomId: 'B' }))],
  ['生徒は強度・使えるモードを変えられない', () => assertFails(updateDoc(doc(stuA, 'users/stuA'), { intensity: { level: 1 }, allowedModes: ['exam'] }))],
  ['生徒はほかの教室の生徒を見られない', () => assertFails(getDoc(doc(stuA, 'users/stuB')))],
  ['生徒はコードの一覧を見られない', () => assertFails(getDoc(doc(stuA, 'classroomCodes/A')))],
  ['joinCodes は一覧できない', () => assertFails(getDocs(collection(stuA, 'joinCodes')))],
  // 登録
  ['生徒用コードで生徒として登録できる', () => assertSucceeds(join('n1', { role: 'student', classroomId: 'A', joinCode: 'STUAAA' }))],
  ['生徒用コードで教室にはなれない', () => assertFails(join('n2', { role: 'admin', classroomId: 'A', joinCode: 'STUAAA' }))],
  ['コードと違う教室には入れない', () => assertFails(join('n3', { role: 'student', classroomId: 'B', joinCode: 'STUAAA' }))],
  ['教室用コードで教室として登録できる', () => assertSucceeds(join('n4', { role: 'admin', classroomId: 'A', joinCode: 'ADMAAA' }))],
  ['講師用コードで講師として登録できる', () => assertSucceeds(join('n5', { role: 'teacher', classroomId: 'A', joinCode: 'TEAAAA' }))],
  ['ないコードでは登録できない', () => assertFails(join('n6', { role: 'student', classroomId: 'A', joinCode: 'NOPE00' }))],
  ['自分で管理者にはなれない', () => assertFails(join('n7', { role: 'owner', classroomId: '', joinCode: 'ADMAAA' }))],
  // 講師A
  ['講師は自分の教室の生徒を見られる', () => assertSucceeds(getDoc(doc(teaA, 'users/stuA')))],
  ['講師は生徒を変えられない', () => assertFails(updateDoc(doc(teaA, 'users/stuA'), { intensity: { level: 5 } }))],
  ['講師は問題を変えられない', () => assertFails(updateDoc(doc(teaA, 'users/stuA/sets/s1'), { nextDue: '2027-01-01' }))],
  ['講師はコードを見られない', () => assertFails(getDoc(doc(teaA, 'classroomCodes/A')))],
  ['講師は記録を既読にできない', () => assertFails(updateDoc(doc(teaA, 'adminAlerts/a1'), { read: false }))],
  ['講師はほかの教室を見られない', () => assertFails(getDoc(doc(teaA, 'users/stuB')))],
  // 教室A
  ['教室は自分の教室の生徒を見られる', () => assertSucceeds(getDoc(doc(roomA, 'users/stuA')))],
  ['教室は自分の教室の生徒の問題を見られる', () => assertSucceeds(getDoc(doc(roomA, 'users/stuA/sets/s1')))],
  ['教室は自分の教室の生徒の強度・モードを変えられる', () => assertSucceeds(updateDoc(doc(roomA, 'users/stuA'), { intensity: { level: 4 }, allowedModes: ['daily', 'exam'] }))],
  ['教室はほかの教室の生徒を見られない', () => assertFails(getDoc(doc(roomA, 'users/stuB')))],
  ['教室はほかの教室の生徒の問題を見られない', () => assertFails(getDoc(doc(roomA, 'users/stuB/sets/s1')))],
  ['教室はほかの教室の生徒を変えられない', () => assertFails(updateDoc(doc(roomA, 'users/stuB'), { allowedModes: ['exam'] }))],
  ['教室は生徒をほかの教室に移せない', () => assertFails(updateDoc(doc(roomA, 'users/stuA'), { classroomId: 'B' }))],
  ['教室は生徒を教室にできない', () => assertFails(updateDoc(doc(roomA, 'users/stuA'), { role: 'admin' }))],
  ['教室は講師を停止できる', () => assertSucceeds(updateDoc(doc(roomA, 'users/teaA'), { role: 'disabled' }))],
  ['教室は講師を再開できる', () => assertSucceeds(updateDoc(doc(roomA, 'users/offA'), { role: 'teacher' }))],
  ['教室は自分の教室の一覧を読める', () => assertSucceeds(usersOf(roomA, 'A'))],
  ['教室は全員の一覧は読めない', () => assertFails(getDocs(collection(roomA, 'users')))],
  ['教室はほかの教室の一覧を読めない', () => assertFails(usersOf(roomA, 'B'))],
  ['教室は自分の教室の記録を見て既読にできる', () => assertSucceeds(updateDoc(doc(roomA, 'adminAlerts/a1'), { read: true }))],
  ['教室はほかの教室の記録を見られない', () => assertFails(getDoc(doc(roomA, 'adminAlerts/b1')))],
  ['教室は自分の教室の実施中を見られる', () => assertSucceeds(getDocs(query(collection(roomA, 'presence'), where('classroomId', '==', 'A'))))],
  ['教室はほかの教室の実施中を見られない', () => assertFails(getDoc(doc(roomA, 'presence/stuB')))],
  ['教室は自分の教室のコードを見られる', () => assertSucceeds(getDoc(doc(roomA, 'classroomCodes/A')))],
  ['教室はほかの教室のコードを見られない', () => assertFails(getDoc(doc(roomA, 'classroomCodes/B')))],
  ['教室は生徒用コードを作り直せる', () => assertSucceeds(updateDoc(doc(roomA, 'classroomCodes/A'), { student: 'STUA22' }))],
  ['教室は教室用コードを変えられない', () => assertFails(updateDoc(doc(roomA, 'classroomCodes/A'), { admin: 'HACK00' }))],
  ['教室は生徒用の新しいコードを作れる', () => assertSucceeds(setDoc(doc(roomA, 'joinCodes/STUA22'), { classroomId: 'A', role: 'student' }))],
  ['教室は教室用のコードを作れない', () => assertFails(setDoc(doc(roomA, 'joinCodes/ADM999'), { classroomId: 'A', role: 'admin' }))],
  ['教室はほかの教室のコードを作れない', () => assertFails(setDoc(doc(roomA, 'joinCodes/STUB99'), { classroomId: 'B', role: 'student' }))],
  ['既存のコードは上書きできない', () => assertFails(setDoc(doc(roomA, 'joinCodes/TEAAAA'), { classroomId: 'A', role: 'student' }))],
  ['教室は教室を作れない', () => assertFails(setDoc(doc(roomA, 'classrooms/C'), { name: 'C' }))],
  // 停止・再開（上で teaA を停止、offA を再開している）
  ['停止した講師は生徒を見られない', () => assertFails(getDoc(doc(teaA, 'users/stuA')))],
  ['再開した講師は生徒を見られる', () => assertSucceeds(getDoc(doc(offA, 'users/stuA')))],
  // 管理者
  ['管理者はどの教室の生徒も見られる', () => assertSucceeds(getDoc(doc(own, 'users/stuB/sets/s1')))],
  ['管理者は全員の一覧を読める', () => assertSucceeds(getDocs(collection(own, 'users')))],
  ['管理者は生徒を教室に入れられる', () => assertSucceeds(updateDoc(doc(own, 'users/stuB'), { classroomId: 'A' }))],
  ['管理者は教室を作れる', () => assertSucceeds(setDoc(doc(own, 'classrooms/C'), { name: '教室C' }))],
  ['管理者はどの教室のコードも見られる', () => assertSucceeds(getDoc(doc(own, 'classroomCodes/B')))],
  ['管理者は教室用コードを作れる', () => assertSucceeds(setDoc(doc(own, 'joinCodes/ADMCCC'), { classroomId: 'C', role: 'admin' }))],
  ['管理者はどの教室の記録も見られる', () => assertSucceeds(getDoc(doc(own, 'adminAlerts/b1')))],
  ['以前の教室アカウントは管理者として扱う', () => assertSucceeds(getDoc(doc(legacy, 'classroomCodes/B')))],
  // 実施中・中断
  ['生徒は自分の教室の名前で実施中を書ける', () => assertSucceeds(setDoc(doc(stuA, 'presence/stuA'), { uid: 'stuA', classroomId: 'A', heartbeat: 2 }))],
  ['生徒はほかの教室の名前では書けない', () => assertFails(setDoc(doc(stuA, 'presence/stuA'), { uid: 'stuA', classroomId: 'B', heartbeat: 3 }))],
  ['生徒は自分の教室あてに中断を記録できる', () => assertSucceeds(addDoc(collection(stuA, 'adminAlerts'), { uid: 'stuA', kind: 'aborted', read: false, classroomId: 'A' }))],
  ['生徒は覚えきれず（final_failed）を記録できる', () => assertSucceeds(addDoc(collection(stuA, 'adminAlerts'), { uid: 'stuA', kind: 'final_failed', read: false, pushed: false, classroomId: 'A', missed: [{ q: 'q', a: 'a' }] }))],
  ['生徒は通知済み（pushed: true）にはできない', () => assertFails(addDoc(collection(stuA, 'adminAlerts'), { uid: 'stuA', kind: 'final_failed', read: false, pushed: true, classroomId: 'A' }))],
  ['生徒は要注意（low_score）は作れない', () => assertFails(addDoc(collection(stuA, 'adminAlerts'), { uid: 'stuA', kind: 'low_score', read: false, classroomId: 'A' }))],
  ['生徒はほかの教室あてには記録できない', () => assertFails(addDoc(collection(stuA, 'adminAlerts'), { uid: 'stuA', kind: 'aborted', read: false, classroomId: 'B' }))],
  ['調整値は管理者だけ変えられる', () => assertFails(setDoc(doc(roomA, 'config/app'), { passRate: 0.1 }))],
];
let ng = 0;
for (const [name, fn] of checks) {
  try { await fn(); console.log('✅', name); } catch (e) { ng++; console.log('❌', name, e.message); }
}
console.log(`${checks.length - ng}/${checks.length} 件 OK`);
await env.cleanup();
process.exit(ng ? 1 : 0);
