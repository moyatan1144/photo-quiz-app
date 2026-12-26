// 毎時実行：生徒が決めた時刻に、未実施の復習をリマインド
// - 苦手リストだけになった・覚えた（日頃用）・期間が終わった（テスト前用）問題セットは対象外
// - 同じ問題セットの未実施通知は maxNotifyPerSet 回まで（実施するとリセット）
import { FieldValue } from 'firebase-admin/firestore';
import { db, messaging } from './admin.mjs';
import { runDaily } from './daily.mjs';
import { isActive } from '../src/shared/modes.js';
import { slotKey, slotToSend } from '../src/shared/notifyTime.js';

const DEFAULTS = { maxNotifyPerSet: 5, weeklyMinMiss: 2, weeklyDay: 0, defaultNotifyHours: [7, 19], captureReminder: true };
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

// 体験（7日間）の人にも送る。期限が過ぎた人には送らない
const users = await db.collection('users').where('role', 'in', ['student', 'trial']).get();
let notified = 0;
let noToken = 0;

for (const u of users.docs) {
  const user = u.data();
  if (user.role === 'trial' && !(user.trialEndsAt > Date.now())) continue;
  const notifyHours = user.notifyHours?.length ? user.notifyHours : cfg.defaultNotifyHours;
  // 設定した時刻を過ぎてから4時間以内の実行なら送る（GitHub の毎時は数時間おきにしか動かないため）
  const slot = slotToSend(notifyHours, hour, user.lastPushKey, today);
  if (slot === null) continue;
  if (!user.fcmTokens?.length) { noToken++; continue; } // アプリで通知をオンにしていない
  const pushKey = slotKey(today, slot);

  const dueSnap = await u.ref.collection('sets').where('nextDue', '<=', today).get();
  const target = dueSnap.docs.filter((s) => {
    const d = s.data();
    return isActive(d, today) && (d.notifyCount ?? 0) < cfg.maxNotifyPerSet;
  });

  // 今日まだ問題を撮影（登録）していないか
  let noCapture = false;
  if (cfg.captureReminder) {
    const startOfToday = Date.parse(today + 'T00:00:00+09:00');
    noCapture = (await u.ref.collection('sets').where('createdAt', '>=', startOfToday).limit(1).get()).empty;
  }

  const messages = [];
  if (target.length || noCapture) {
    const todo = [
      ...(target.length ? [`復習が ${target.length} セット`] : []),
      ...(noCapture ? ['今日の問題の撮影'] : []),
    ];
    messages.push({
      title: '今日のやること',
      body: `${todo.join('・')}が残っています。${target.length ? '忘れる前に解こう！' : '解いた問題を撮って登録しよう！'}`,
      url: target.length ? '/today' : '/capture',
      tag: target.length ? 'review' : 'capture',
    });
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
console.log(`完了：生徒${users.size}人 / 通知${notified}人 / 送る時刻だが通知がオフ${noToken}人`);

// ---- 覚えられないままサイクルが終わった（final_failed）→ 教室・管理者へ通知 ----
// アプリがテストの保存時に adminAlerts に書く（pushed: false）。ここでまとめて送って pushed: true にする
const failed = (await db.collection('adminAlerts').where('kind', '==', 'final_failed').where('pushed', '==', false).get()).docs;
if (failed.length) {
  const list = failed.map((d) => ({ ref: d.ref, ...d.data() }));
  const admins = (await db.collection('users').where('role', 'in', ['admin', 'owner']).get()).docs;
  for (const ad of admins) {
    const me = ad.data();
    const isOwner = me.role === 'owner' || !me.classroomId;
    const mine = isOwner ? list : list.filter((a) => a.classroomId === me.classroomId);
    if (!mine.length || !me.fcmTokens?.length) continue;
    const body = mine.slice(0, 4).map((a) => `${a.name}「${a.setTitle}」${a.score}%`).join('、') + (mine.length > 4 ? ` ほか${mine.length - 4}件` : '');
    const r = await push(me.fcmTokens, { title: `覚えきれずにサイクル終了 ${mine.length}件`, body, url: isOwner ? '/owner' : '/classroom', tag: 'final_failed' });
    if (r.invalid.length && !DRY) await ad.ref.update({ fcmTokens: FieldValue.arrayRemove(...r.invalid) });
  }
  if (!DRY) {
    const batch = db.batch();
    for (const a of list) batch.update(a.ref, { pushed: true });
    await batch.commit();
  }
  console.log(`サイクル終了の通知：${failed.length}件`);
}
