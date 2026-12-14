// 毎時実行：生徒が決めた時刻に、未実施の復習をリマインド
// - 苦手リストだけになった・覚えた（日頃用）・期間が終わった（テスト前用）問題セットは対象外
// - 同じ問題セットの未実施通知は maxNotifyPerSet 回まで（実施するとリセット）
import { FieldValue } from 'firebase-admin/firestore';
import { db, messaging } from './admin.mjs';
import { runDaily } from './daily.mjs';
import { isActive } from '../src/shared/modes.js';

const DEFAULTS = { maxNotifyPerSet: 5, weeklyMinMiss: 2, weeklyDay: 0, defaultNotifyHours: [7, 19] };
const JST = 9 * 3600 * 1000;
const nowJst = new Date(Date.now() + JST);
const today = nowJst.toISOString().slice(0, 10);
const hour = process.env.FORCE_HOUR ? Number(process.env.FORCE_HOUR) : nowJst.getUTCHours();
const weekday = nowJst.getUTCDay();
const DRY = process.env.DRY_RUN === '1';

const cfgSnap = await db.doc('config/app').get();
const cfg = { ...DEFAULTS, ...(cfgSnap.exists ? cfgSnap.data() : {}) };
console.log(`JST ${today} ${hour}時 (曜日${weekday}) dry=${DRY}`);

// 1日1回の集計（その日最初の実行で。実行が遅れても取りこぼさない）
await runDaily({ today, dry: DRY, force: process.env.FORCE_DAILY === '1' });

async function push(tokens, data) {
  if (!tokens?.length) return { sent: 0, invalid: [] };
  if (DRY) { console.log('  [dry] push', tokens.length, data.title, data.body); return { sent: tokens.length, invalid: [] }; }
  const res = await messaging.sendEachForMulticast({ tokens, data, webpush: { headers: { Urgency: 'high', TTL: '3600' } } });
  const invalid = res.responses
    .map((r, i) => (!r.success && /registration-token-not-registered|invalid-argument/.test(r.error?.code ?? '') ? tokens[i] : null))
    .filter(Boolean);
  return { sent: res.successCount, invalid };
}

const users = await db.collection('users').where('role', '==', 'student').get();
let notified = 0;

for (const u of users.docs) {
  const user = u.data();
  const notifyHours = user.notifyHours?.length ? user.notifyHours : cfg.defaultNotifyHours;
  const pushKey = `${today}-${hour}`;
  if (!notifyHours.includes(hour) || user.lastPushKey === pushKey) continue;

  const dueSnap = await u.ref.collection('sets').where('nextDue', '<=', today).get();
  const target = dueSnap.docs.filter((s) => {
    const d = s.data();
    return isActive(d, today) && (d.notifyCount ?? 0) < cfg.maxNotifyPerSet;
  });

  const messages = [];
  if (target.length) {
    messages.push({ title: '今日の復習', body: `復習が ${target.length} セット残っています。忘れる前に解こう！`, url: '/', tag: 'review' });
  }
  if (weekday === cfg.weeklyDay) {
    const weeklyDone = await u.ref.collection('attempts').where('day', '==', today).where('type', '==', 'weekly').limit(1).get();
    if (weeklyDone.empty) {
      const cand = await u.ref.collection('questions').where('missCount', '>=', cfg.weeklyMinMiss).limit(1).get();
      if (!cand.empty) messages.push({ title: '今週のまとめテスト', body: 'まちがえた問題のまとめテストに挑戦しよう', url: '/setup/weekly', tag: 'weekly' });
    }
  }
  if (!messages.length) continue;

  let invalid = [];
  let reviewSent = false;
  for (const m of messages) {
    const r = await push(user.fcmTokens, m);
    invalid = invalid.concat(r.invalid);
    if (m.tag === 'review' && r.sent > 0) reviewSent = true;
  }
  if (!DRY) {
    const batch = db.batch();
    batch.update(u.ref, {
      lastPushKey: pushKey,
      ...(invalid.length ? { fcmTokens: FieldValue.arrayRemove(...invalid) } : {}),
    });
    // 実際に届けた回数だけ数える
    if (reviewSent) for (const s of target) batch.update(s.ref, { notifyCount: FieldValue.increment(1) });
    await batch.commit();
  }
  notified++;
  console.log(`- ${user.displayName}: 対象${target.length}セット 通知${messages.length}件`);
}
console.log(`完了：生徒${users.size}人 / 通知${notified}人`);
