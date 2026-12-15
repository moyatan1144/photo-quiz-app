// 問題ごとの暗記の評価（5段階：1=覚えた … 5=超苦手）と、苦手・超苦手リストの自動判定

/** 直近いくつの結果で判断するか */
export const RECENT_SIZE = 5;

export const MEMORY_LEVELS = {
  1: { label: '覚えた', note: '直近3回つづけて正解' },
  2: { label: 'ほぼ覚えた', note: '直近の正答率80%以上' },
  3: { label: 'あいまい', note: '直近の正答率50%以上' },
  4: { label: '苦手', note: '正答率50%未満・苦手リスト' },
  5: { label: '超苦手', note: 'アプリでは覚えられない → ノートで暗記' },
};

/**
 * 1問の結果を反映する
 * - 累計ミスが weakThreshold に達したら苦手リストへ
 * - 苦手リストに入ってからのミスが superWeakMiss に達したら超苦手（アナログ暗記へ切り替え）
 * - 苦手リストの問題でも、3回つづけて正解したら苦手リストから外す（覚えたと判断）
 */
export function recordAnswer(q, correct, cfg = {}) {
  const weakThreshold = cfg.weakThreshold ?? 5;
  const superWeakMiss = cfg.superWeakMiss ?? 3;
  const missCount = (q.missCount || 0) + (correct ? 0 : 1);
  const correctCount = (q.correctCount || 0) + (correct ? 1 : 0);
  const recent = [...(q.recent || []), !!correct].slice(-RECENT_SIZE);
  let weak = !!q.weak;
  let weakMiss = q.weakMiss || 0;
  let superWeak = !!q.superWeak;
  if (weak && !correct) weakMiss += 1;
  if (!weak && missCount >= weakThreshold) { weak = true; weakMiss = 0; }
  if (weak && weakMiss >= superWeakMiss) superWeak = true;
  if (weak && !superWeak && recent.length >= 3 && recent.slice(-3).every(Boolean)) { weak = false; weakMiss = 0; }
  return { missCount, correctCount, recent, weak, weakMiss, superWeak };
}

/** 5段階の評価（まだ解いていなければ null） */
export function memoryLevel(q) {
  if (q.superWeak) return 5;
  if (q.weak) return 4;
  let r = q.recent;
  if (!r || !r.length) {
    // 以前のデータ（直近の記録がない）は累計から
    const n = (q.correctCount || 0) + (q.missCount || 0);
    if (!n) return null;
    const acc = (q.correctCount || 0) / n;
    return acc >= 0.8 ? 2 : acc >= 0.5 ? 3 : 4;
  }
  if (r.length >= 3 && r.slice(-3).every(Boolean)) return 1;
  const acc = r.filter(Boolean).length / r.length;
  if (acc >= 0.8 && r[r.length - 1]) return 2;
  if (acc >= 0.5) return 3;
  return 4;
}

/** ノートで覚えたら、アプリでの確認に戻す（苦手リストで練習） */
export const backToDigital = () => ({ superWeak: false, weak: true, weakMiss: 0, recent: [] });

/** 評価ごとの件数 { 1: n, …, 5: n, none: n } */
export function levelCounts(questions) {
  const c = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, none: 0 };
  for (const q of questions) c[memoryLevel(q) ?? 'none'] += 1;
  return c;
}
