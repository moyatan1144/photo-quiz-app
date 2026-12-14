// 問題セットのモード（日頃用／テスト前用／受験用）と学年による使える期間
export const MODES = {
  daily: { label: '日頃用', short: '日頃', note: '覚えたら終わり。定期テスト向け' },
  pretest: { label: 'テスト前用', short: 'テスト前', note: '期間限定でサイクルを回す。テスト日が終わったら消える' },
  exam: { label: '受験用', short: '受験', note: '覚えても復習サイクルを続ける' },
};

/** 学年は数値で：中1=7 … 中3=9、高1=10 … 高3=12、0=未設定/その他 */
export const GRADES = [
  { value: 7, label: '中1' }, { value: 8, label: '中2' }, { value: 9, label: '中3' },
  { value: 10, label: '高1' }, { value: 11, label: '高2' }, { value: 12, label: '高3' },
  { value: 0, label: 'その他・未設定' },
];
export const gradeLabel = (g) => GRADES.find((x) => x.value === g)?.label ?? '未設定';

/** 年度（4月始まり） */
export const schoolYear = (day) => {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  return m >= 4 ? y : y - 1;
};

/** 登録時の学年と年度から、その日の学年を出す（4月に自動で進級。高3より上は卒業扱い=13） */
export function gradeAt(user, day) {
  if (!user?.grade) return 0;
  const g = user.grade + (schoolYear(day) - (user.gradeYear ?? schoolYear(day)));
  return Math.min(g, 13);
}

/** 学年内の何か月目か（4月=0 … 3月=11）を含めた通し番号 */
const pos = (grade, month) => grade * 12 + ((month + 8) % 12);

/** 使える期間（ホワイトボードの通り）。config/app.modeWindows で上書き可 */
export const DEFAULT_MODE_WINDOWS = {
  daily: { from: { grade: 10, month: 4 }, to: { grade: 12, month: 7 } },   // 高1 4月〜高3 7月
  exam: { from: { grade: 11, month: 11 }, to: { grade: 12, month: 3 } },   // 高2 11月〜高3 3月
  pretest: null,                                                         // いつでも
};

/**
 * その日に新しく登録できるモード。
 * 高校生以外（中学生・未設定）は期間の制限をかけない（ホワイトボードは高校生の期間のみ）
 */
export function availableModes(user, day, windows = DEFAULT_MODE_WINDOWS) {
  const g = gradeAt(user, day);
  const all = Object.keys(MODES);
  if (g < 10 || g > 12) return all;
  const p = pos(g, Number(day.slice(5, 7)));
  return all.filter((m) => {
    const w = { ...DEFAULT_MODE_WINDOWS, ...(windows || {}) }[m];
    if (!w) return true;
    return pos(w.from.grade, w.from.month) <= p && p <= pos(w.to.grade, w.to.month);
  });
}

const addDays = (day, n) => {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** テスト前用の期間：1〜14日 */
export const PRETEST_MIN_DAYS = 1;
export const PRETEST_MAX_DAYS = 14;
export function clampTestDay(today, testDay) {
  const min = addDays(today, PRETEST_MIN_DAYS);
  const max = addDays(today, PRETEST_MAX_DAYS);
  return testDay < min ? min : testDay > max ? max : testDay;
}

/** テスト前用の回し方：期間内で 翌日→翌日→2日後→3日後…（テスト日を超えない） */
export const PRETEST_INTERVALS = [1, 1, 2, 3];

/** 作成直後の予定 */
export function initialFor(mode, today, intervals, testDay) {
  if (mode === 'pretest') return { stage: 0, nextDue: addDays(today, 1) > testDay ? testDay : addDays(today, 1) };
  return { stage: 0, nextDue: addDays(today, intervals[0]) };
}

/**
 * 復習の結果から次の予定を決める（モード別）
 * - 日頃用：合格で段階を進め、最後の段階で合格したら「覚えた」= graduated（以降は出ない）
 * - 受験用：最後の段階でも終わらず、最後の間隔で回し続ける
 * - テスト前用：期間内で短い間隔で回す。テスト日以降の予定にはしない
 * 不合格はどのモードも翌日
 */
export function scheduleAfter(set, score, today, intervals, passRate) {
  const mode = set.mode || 'daily';
  const pass = score >= passRate;
  if (mode === 'pretest') {
    const end = set.testDay;
    if (today >= end) return { stage: set.stage || 0, nextDue: end, graduated: false, finished: true };
    const stage = pass ? Math.min((set.stage || 0) + 1, PRETEST_INTERVALS.length - 1) : 0;
    const nd = addDays(today, pass ? PRETEST_INTERVALS[stage] : 1);
    return { stage, nextDue: nd > end ? end : nd, graduated: false };
  }
  if (!pass) return { stage: 0, nextDue: addDays(today, intervals[0]), graduated: false };
  const last = intervals.length - 1;
  if (mode === 'daily' && (set.stage || 0) >= last) {
    return { stage: last, nextDue: addDays(today, intervals[last]), graduated: true };
  }
  const stage = Math.min((set.stage || 0) + 1, last);
  return { stage, nextDue: addDays(today, intervals[stage]), graduated: false };
}

/** 普段の復習の対象か（苦手だけになった・覚えた・期間が終わったものは除く） */
export function isActive(set, today) {
  if ((set.activeCount ?? 1) <= 0) return false;
  if (set.graduated || set.archived) return false;
  if (set.mode === 'pretest' && set.testDay && set.testDay < today) return false;
  return true;
}

/**
 * 生徒が使えるモード（管理者が生徒ごとに許可する）。
 * 未設定の生徒は日頃用・テスト前用。受験用は管理者が許可したときだけ
 * （学年による自動判定 availableModes は使っていない。必要になったら戻せるよう残している）
 */
export const DEFAULT_ALLOWED_MODES = ['daily', 'pretest'];
export function allowedModesOf(user) {
  const list = user?.allowedModes;
  return Array.isArray(list) && list.length ? Object.keys(MODES).filter((m) => list.includes(m)) : DEFAULT_ALLOWED_MODES;
}
