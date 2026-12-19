// Firestore エミュレーターで日次集計を検証する
// 実行：npx firebase emulators:exec --only firestore --project demo-pqa "node scripts/emulator-check.mjs"
import assert from 'node:assert/strict';
import { db } from './admin.mjs';
import { runDaily } from './daily.mjs';

const today = '2026-12-10';
const y = '2026-12-09';
const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ts = (day, h) => Date.parse(day + 'T00:00:00Z') - 9 * 3600e3 + h * 3600e3;

async function seed() {
  await db.doc('users/owner1').set({ role: 'owner', displayName: '管理者', fcmTokens: [] });
  await db.doc('users/roomA').set({ role: 'admin', classroomId: 'A', displayName: '教室A', fcmTokens: [] });
  // まじめ：テスト8日前
  const a = db.doc('users/good');
  await a.set({ role: 'student', displayName: 'まじめ', fcmTokens: [], score: 90, intensity: { level: 3, source: 'rule', reason: '', decidedAt: 0 } });
  await a.collection('sets').doc('s1').set({ title: 'A', stage: 2, nextDue: '2026-12-16', lastDoneDay: y, createdAt: ts('2026-11-20', 10), activeCount: 3 });
  await a.collection('sets').doc('s2d').set({ title: 'B2', mode: 'daily', stage: 2, nextDue: '2026-12-20', cycleStart: '2026-12-01', lastDoneDay: '2026-12-08', lastPass: true, createdAt: ts('2026-12-01', 10), activeCount: 2 });
  await a.collection('sets').doc('s2').set({ title: 'B', mode: 'exam', stage: 3, nextDue: '2026-12-22', lastDoneDay: '2026-12-08', createdAt: ts('2026-11-01', 10), activeCount: 2 });
  await a.collection('attempts').add({ type: 'review', setId: 's1', day: y, total: 10, correct: 8, score: 0.8, durationSec: 300, aborted: false, startedAt: ts(y, 19) });
  await a.collection('events').add({ type: 'test', title: '期末テスト', start: '2026-12-18', end: '2026-12-22', targetScore: 85, createdBy: 'student', createdAt: 0 });
  for (let i = 1; i <= 13; i++) {
    await a.collection('daily').doc(addDays(y, -i)).set({ day: addDays(y, -i), dueSets: 1, doneSets: 1, sessions: 1, aborted: 0, answered: 10, correct: 8 });
  }
  // サボり：前回70点、未実施がたまっている
  const b = db.doc('users/lazy');
  await b.set({ role: 'student', classroomId: 'A', displayName: 'サボり', fcmTokens: [], score: 70 });
  for (let i = 0; i < 4; i++) await b.collection('sets').doc('x' + i).set({ title: 'X' + i, stage: 0, nextDue: addDays(y, -i), lastDoneDay: null, createdAt: ts('2026-11-25', 10), activeCount: 2 });
  await b.collection('attempts').add({ type: 'review', setId: 'x0', day: y, total: 5, correct: 1, score: 0, durationSec: 40, aborted: true, startedAt: ts(y, 22) });
  for (let i = 1; i <= 13; i++) {
    await b.collection('daily').doc(addDays(y, -i)).set({ day: addDays(y, -i), dueSets: 2, doneSets: i % 3 === 0 ? 2 : 0, sessions: i % 3 === 0 ? 1 : 0, aborted: 0 });
  }
  // テスト前用：テスト日（12/09）が終わった → 12/10 の集計で消える。12/09 は予定に数える
  await b.collection('sets').doc('pre').set({ title: 'P', mode: 'pretest', testDay: y, stage: 1, nextDue: y, lastDoneDay: null, createdAt: ts('2026-12-05', 10), activeCount: 2 });
  await b.collection('questions').doc('pq').set({ setId: 'pre', question: 'q', answer: 'a', missCount: 2, correctCount: 0, weak: false });
  // 日頃用で覚えたものは対象外
  await b.collection('sets').doc('grad').set({ title: 'G', mode: 'daily', graduated: true, stage: 4, nextDue: '2026-12-01', createdAt: ts('2026-10-01', 10), activeCount: 2 });
  // 苦手だけになったセットは対象外
  await b.collection('sets').doc('weakonly').set({ title: 'W', stage: 0, nextDue: '2026-12-01', lastDoneDay: null, createdAt: ts('2026-11-25', 10), activeCount: 0 });
}

await seed();
const logs = [];
await runDaily({ today, log: (m) => { logs.push(m); console.log(m); } });

const good = (await db.doc('users/good').get()).data();
const gd = (await db.doc(`users/good/daily/${y}`).get()).data();
assert.equal(gd.dueSets, 1, 'まじめ：予定1（s1を実施）');
assert.equal(gd.doneSets, 1);
assert.deepEqual(gd.studyHours, [19]);
assert.equal(gd.accuracy, 0.8);
assert.equal(good.score, 100);
assert.equal(good.intensity.level, 4, 'テスト8日前なので Lv4');
assert.equal(good.intensity.source, 'rule');
const s2 = (await db.doc('users/good/sets/s2').get()).data();
assert.equal(s2.nextDue, '2026-12-17', 's2（受験用）：12/08 + Lv4のstage3(9日) = 12/17 に前倒し');
assert.equal((await db.doc('users/good/sets/s2d').get()).data().nextDue, '2026-12-20', '日頃用は強度で動かない（最終チェック日のまま）');
const glog = await db.collection('users/good/intensityLog').get();
assert.equal(glog.size, 1);
assert.equal(glog.docs[0].data().prevLevel, 3);

const lazy = (await db.doc('users/lazy').get()).data();
const ld = (await db.doc(`users/lazy/daily/${y}`).get()).data();
assert.equal(ld.dueSets, 5, 'サボり：12/09以前が期限の4セット＋テスト前用（苦手だけ・覚えたは除外）');
assert.equal((await db.doc('users/lazy/sets/pre').get()).data().archived, true, 'テスト前用はテスト日が過ぎたら終了');
assert.equal((await db.doc('users/lazy/questions/pq').get()).data().archived, true, '問題も終了');
assert.equal(lazy.summary.nextDue, addDays(y, -3), '未実施判定は終了したテスト前用を除く');
assert.equal(ld.doneSets, 0);
assert.equal(ld.aborted, 1);
assert.ok(lazy.score < 60, `サボりのスコアが基準未満（${lazy.score}）`);
assert.equal(lazy.intensity.level, 2, 'スコアが低いので軽く');
const alert = (await db.doc(`adminAlerts/low_lazy_${today}`).get()).data();
assert.equal(alert.kind, 'low_score');
assert.equal(alert.classroomId, 'A', '記録は生徒の教室あて');

// 2回目は実行しない／管理者固定は変えない
await db.doc('users/good').update({ intensity: { level: 2, source: 'admin', reason: '部活', decidedAt: 0, lockedUntil: '2026-12-20' } });
await runDaily({ today, log: () => {} });
assert.equal((await db.doc('users/good').get()).data().intensity.level, 2, '同じ日は再実行しない');
await runDaily({ today: '2026-12-11', log: () => {} });
const g2 = (await db.doc('users/good').get()).data();
assert.equal(g2.intensity.level, 2, '管理者固定中は変えない');
assert.equal(g2.aiSuggestion.level, 4, 'AIの提案は記録される');

console.log('\n✅ 日次集計の検証 OK');
process.exit(0);
