// 毎時実行：生徒への復習リマインド通知・未実施者を管理者へ通知
import { FieldValue } from 'firebase-admin/firestore';
import { db, messaging } from './admin.mjs';

const DEFAULTS = {
  maxNotifyPerSet: 5, weeklyMinMiss: 2, weeklyDay: 0, defaultNotifyHours: [7, 19], adminAlertHour: 21,
};
const JST = 9 * 3600 * 1000;
const nowJst = new Date(Date.now() + JST);
const today = nowJst.toISOString().slice(0, 10);
const hour = process.env.FORCE_HOUR ? Number(process.env.FORCE_HOUR) : nowJst.getUTCHours();
const weekday = nowJst.getUTCDay();
const DRY = process.env.DRY_RUN === '1';

const cfgSnap = await db.doc('config/app').get();
const cfg = { ...DEFAULTS, ...(cfgSnap.exists ? cfgSnap.data() : {}) };
console.log(`JST ${today} ${hour}時 (曜日${weekday}) dry=${DRY}`);

async function push(tokens, data) {
  if (!tokens?.length) return [];
  if (DRY) { console.log('  [dry] push', tokens.length, data.title, data.body); return []; }
  const res = await messaging.sendEachForMulticast({
    tokens,
    data,
    webpush: { headers: { Urgency: 'high', TTL: '3600' } },
  });
  // 無効になったトークンを返す（アプリ削除・通知オフなど）
  return res.responses
    .map((r, i) => (!r.success && /registration-token-not-registered|invalid-argument/.test(r.error?.code ?? '') ? tokens[i] : null))
    .filter(Boolean);
}

const users = await db.collection('users').get();
const students = users.docs.filter((d) => d.data().role === 'student');
const admins = users.docs.filter((d) => d.data().role === 'admin');
const notDone = [];

for (const u of students) {
  const user = u.data();
  const ref = u.ref;
  const dueSnap = await ref.collection('sets').where('nextDue', '<=', today).get();
  const due = dueSnap.docs;
  const notifyHours = user.notifyHours?.length ? user.notifyHours : cfg.defaultNotifyHours;
  const pushKey = `${today}-${hour}`;

  if (notifyHours.includes(hour) && user.lastPushKey !== pushKey) {
    const messages = [];
    // 通知上限（1セットにつき maxNotifyPerSet 日まで）に達していないセットだけ数える
    const target = due.filter((s) => (s.data().notifyCount ?? 0) < cfg.maxNotifyPerSet);
    if (target.length) {
      messages.push({ title: '今日の復習', body: `復習が ${target.length} セット残っています。忘れる前に解こう！`, url: '/', tag: 'review' });
    }
    if (weekday === cfg.weeklyDay) {
      const weeklyDone = await ref.collection('attempts').where('day', '==', today).where('type', '==', 'weekly').limit(1).get();
      if (weeklyDone.empty) {
        const cand = await ref.collection('questions').where('missCount', '>=', cfg.weeklyMinMiss).limit(1).get();
        if (!cand.empty) messages.push({ title: '今週のまとめテスト', body: 'まちがえた問題のまとめテストに挑戦しよう', url: '/setup/weekly', tag: 'weekly' });
      }
    }
    let invalid = [];
    for (const m of messages) invalid = invalid.concat(await push(user.fcmTokens, m));
    if (!DRY) {
      const batch = db.batch();
      batch.update(ref, {
        lastPushKey: pushKey,
        ...(invalid.length ? { fcmTokens: FieldValue.arrayRemove(...invalid) } : {}),
      });
      // 1日1回だけ各セットの通知回数を数える
      for (const s of target) {
        if (s.data().lastNotifiedDay !== today) {
          batch.update(s.ref, { notifyCount: FieldValue.increment(1), lastNotifiedDay: today });
        }
      }
      await batch.commit();
    }
    console.log(`- ${user.displayName}: 未実施${due.length} 通知${messages.length}件`);
  }

  // 管理者へ：指定時刻の時点で今日の復習が残っている生徒
  if (hour === cfg.adminAlertHour && due.length > 0) {
    notDone.push(user.displayName);
    if (!DRY) {
      await db.doc(`adminAlerts/${u.id}_${today}`).set({
        uid: u.id, name: user.displayName, day: today, kind: 'not_done', dueCount: due.length,
        createdAt: Date.now(), read: false,
      }, { merge: true });
    }
  }
}

if (notDone.length) {
  const body = `${notDone.slice(0, 5).join('、')}${notDone.length > 5 ? ` ほか${notDone.length - 5}人` : ''} が今日の復習をまだしていません`;
  for (const a of admins) {
    const invalid = await push(a.data().fcmTokens, { title: `未実施 ${notDone.length}人`, body, url: '/admin', tag: 'admin' });
    if (invalid.length && !DRY) await a.ref.update({ fcmTokens: FieldValue.arrayRemove(...invalid) });
  }
}
console.log(`完了：生徒${students.length}人 / 未実施通知${notDone.length}人`);
