// 通知を送る時刻の判定（scripts/notify.mjs から使う）
// GitHub Actions の「毎時」は実際には数時間おきにしか動かない（日によって 1日4回ほど・時刻もばらばら）。
// 以前は「設定した時刻ちょうどの回」だけ送っていたため、ほとんど送れていなかった。
// → 設定した時刻を過ぎてから CATCH_UP 時間以内の回なら送る（同じ時刻の分は1回だけ。夜遅くは送らない）

export const CATCH_UP_HOURS = 4;
export const QUIET_FROM = 22; // 22時以降は送らない

const pad = (h) => String(h).padStart(2, '0');
export const slotKey = (today, h) => `${today}-${pad(h)}`;

/**
 * 今回の実行で送るべき通知時刻（無ければ null）
 * hours：生徒が選んだ時刻、nowHour：いまの時（日本時間）、lastKey：最後に送った時刻のキー
 */
export function slotToSend(hours, nowHour, lastKey, today, catchUp = CATCH_UP_HOURS, quietFrom = QUIET_FROM) {
  if (nowHour >= quietFrom) return null;
  const cand = (hours || []).filter((h) => h <= nowHour && nowHour - h < catchUp).sort((a, b) => b - a);
  if (!cand.length) return null;
  const key = slotKey(today, cand[0]);
  // 同じ時刻・それより後の時刻の分をもう送っていれば送らない
  if (lastKey && lastKey.startsWith(today) && lastKey >= key) return null;
  return cand[0];
}
