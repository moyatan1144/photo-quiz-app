// 暗記の強度（Lv1〜5）。intervals：合格するごとの次回までの日数、passRate：合格ライン
// Firestore の config/app.levels で上書き可能
export const LEVELS = {
  1: { label: 'ゆったり', intervals: [1, 4, 10, 21, 40], passRate: 0.6, note: '習慣づくり優先。量を減らして毎日続ける' },
  2: { label: 'やや軽め', intervals: [1, 3, 8, 18, 35], passRate: 0.65, note: '定着している人向けに間隔を広めに' },
  3: { label: '標準', intervals: [1, 3, 7, 14, 30], passRate: 0.7, note: 'ふだんの復習サイクル' },
  4: { label: 'テスト前', intervals: [1, 2, 5, 9, 14], passRate: 0.8, note: 'テスト2週間前から。間隔を縮めて回転を上げる' },
  5: { label: '直前', intervals: [1, 1, 2, 4, 7], passRate: 0.9, note: 'テスト直前。ほぼ毎日回して仕上げる' },
};

export const DEFAULT_LEVEL = 3;

export function levelOf(levels, n) {
  const all = { ...LEVELS, ...(levels || {}) };
  return all[n] || all[DEFAULT_LEVEL];
}

const addDays = (day, n) => {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

/**
 * 強度を変えたときの問題セットの次回日。
 * - 未実施（nextDue <= today）のものはそのまま
 * - それ以外は「最後に解いた日（なければ作成日）＋新しい強度の日数」。今日より前にはしない
 */
export function rescheduleSet(set, intervals, today, createdDay) {
  if (set.nextDue <= today) return set.nextDue;
  // テスト前用は期間で決まるので強度では動かさない。覚えた・終了したものも対象外
  // 日頃用・受験用も写真のサイクル（作成日からの日数）で決まるので強度では動かさない
  if (set.mode === 'pretest' || (set.mode || 'daily') === 'daily' || set.mode === 'exam' || set.graduated || set.archived) return set.nextDue;
  const base = set.lastDoneDay || createdDay;
  const stage = Math.min(set.stage || 0, intervals.length - 1);
  const due = addDays(base, intervals[stage]);
  return due < today ? today : due;
}

/** 次に来るテスト・入試（終わっていないもの）。テスト週間は開始日、入試は当日までの日数 */
export function nextEvent(events, today) {
  const upcoming = (events || [])
    .filter((e) => (e.end || e.start) >= today)
    .map((e) => ({ ...e, daysTo: Math.max(0, daysBetween(today, e.start)) }))
    .sort((a, b) => a.daysTo - b.daysTo);
  return upcoming[0] || null;
}

/**
 * AI が使えないときの判断（ルール）。f は judgeFeatures の結果
 * テスト・入試が近いほど強く、スコアが低く予定が無い人は軽くして習慣づくりを優先
 */
export function ruleLevel(f) {
  let lv = DEFAULT_LEVEL;
  let reason = 'ふだんの復習サイクル';
  if (f.daysToEvent !== null && f.daysToEvent <= 5) { lv = 5; reason = `${f.eventTitle}まで${f.daysToEvent}日：直前モード`; }
  else if (f.daysToEvent !== null && f.daysToEvent <= 14) { lv = 4; reason = `${f.eventTitle}まで${f.daysToEvent}日：テスト前モード`; }
  else if (f.score !== null && f.score < 40) { lv = 2; reason = `実施スコア${f.score}点：量を減らして習慣を立て直す`; }
  else if (f.accuracy !== null && f.accuracy >= 0.9 && f.score !== null && f.score >= 80) { lv = 2; reason = '正答率が高く定着しているので間隔を広げる'; }
  // 目標点が高く、正答率が低いなら1段上げる
  if (lv < 5 && f.targetScore && f.accuracy !== null && f.targetScore >= 80 && f.accuracy < 0.7 && f.daysToEvent !== null && f.daysToEvent <= 30) {
    lv += 1; reason += `／目標${f.targetScore}点に対し正答率${Math.round(f.accuracy * 100)}%なので強化`;
  }
  return { level: lv, reason };
}
