// 実施スコア（サボり度の評価軸）。直近 days 日の習慣データから 0〜100 点
export const DEFAULT_SCORE = {
  days: 14,
  threshold: 60,
  weights: { completion: 50, consistency: 20, backlog: 15, focus: 15 },
  backlogMax: 5, // 未実施がこのセット数たまると backlog は0点
};

/**
 * daily: [{ dueSets, doneSets, sessions, aborted }]（直近 days 日分）
 * overdueNow: 今たまっている未実施セット数
 * 予定が1日も無ければ null（評価しない）
 */
export function computeScore(daily, overdueNow, opt = DEFAULT_SCORE) {
  const o = { ...DEFAULT_SCORE, ...(opt || {}), weights: { ...DEFAULT_SCORE.weights, ...(opt?.weights || {}) } };
  const dueDays = daily.filter((d) => (d.dueSets || 0) > 0);
  if (dueDays.length === 0) return { score: null, parts: null };
  const due = dueDays.reduce((s, d) => s + d.dueSets, 0);
  const done = dueDays.reduce((s, d) => s + Math.min(d.doneSets || 0, d.dueSets), 0);
  const fullDays = dueDays.filter((d) => (d.doneSets || 0) >= d.dueSets).length;
  const sessions = daily.reduce((s, d) => s + (d.sessions || 0) + (d.aborted || 0), 0);
  const aborted = daily.reduce((s, d) => s + (d.aborted || 0), 0);
  const parts = {
    completion: o.weights.completion * (done / due),
    consistency: o.weights.consistency * (fullDays / dueDays.length),
    backlog: o.weights.backlog * Math.max(0, 1 - (overdueNow || 0) / o.backlogMax),
    focus: o.weights.focus * (sessions ? 1 - aborted / sessions : 1),
  };
  for (const k of Object.keys(parts)) parts[k] = Math.round(parts[k] * 10) / 10;
  const score = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
  return { score, parts };
}
