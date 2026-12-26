// 問題セットのモード（日頃用／テスト前用／受験用）と学年による使える期間
export const MODES = {
  daily: { label: '日頃用', short: '日頃', note: '覚えたら終わり。定期テスト向け' },
  pretest: { label: 'テスト前用', short: 'テスト前', note: '「当日／1週間／2週間で覚える」のように期日を決めて詰めて回す。期日が終わったら消える' },
  exam: { label: '受験用', short: '受験', note: '日頃用と同じ3週間のサイクルのあと、月1回くらい確認（8択）。覚えたら自分で消せる' },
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

/** テスト前用の期間：0（当日＝1日で覚える）〜14日 */
export const PRETEST_MIN_DAYS = 0;
export const PRETEST_MAX_DAYS = 14;
export function clampTestDay(today, testDay) {
  const min = addDays(today, PRETEST_MIN_DAYS);
  const max = addDays(today, PRETEST_MAX_DAYS);
  return testDay < min ? min : testDay > max ? max : testDay;
}

/**
 * テスト前用：「○日で覚える」。期日（testDay）を最終チェックにして、そこまで詰めて回す
 * - 作成日から 1,2,4,6,9,12 日目（期日より前のもの）＋期日 に出題
 * - 70%以上 → 次の予定日、70%未満 → 翌日もう一度（期日は超えない）
 * - 期日の最終チェック：70%以上 → 覚えた／未満 → 間違えた問題を書き出し
 * 例：1週間 → 1,2,4,6,7 日目、2週間 → 1,2,4,6,9,12,14 日目
 */
export const PRETEST_PLAN = [1, 2, 4, 6, 9, 12];
export const PRETEST_CHOICES = [0, 7, 14];
/** 選択肢の名前（0=当日） */
export const pretestLabel = (n) => (n === 0 ? '当日' : n === 7 ? '1週間' : n === 14 ? '2週間' : `${n}日`);

/**
 * 当日（1日で覚える）：その日のうちに時間をあけて SAME_DAY_ROUNDS 回。
 * 最後の回が最終チェック（70%以上で覚えた）。未満なら SAME_DAY_MAX 回まで続け、それでも未満なら書き出し
 */
export const SAME_DAY_ROUNDS = 3;
export const SAME_DAY_MAX = 5;
export const SAME_DAY_GAP_MIN = 30;
export const pretestPlan = (days) => [...PRETEST_PLAN.filter((d) => d < days), days];
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

export function schedulePretest(set, score, today, passRate = 0.7, now = Date.now()) {
  const end = set.testDay;
  const start = set.cycleStart || today;
  const pass = score >= passRate;
  const stage = (set.stage || 0) + 1;
  // 当日（作成日＝期日）：その日のうちに何回か
  if (start === end && today <= end) {
    if (stage >= SAME_DAY_ROUNDS && pass) return { stage, nextDue: end, lastPass: pass, final: 'pass', cycleStart: start, finished: true };
    if (stage >= SAME_DAY_MAX) return { stage, nextDue: end, lastPass: pass, final: 'fail', cycleStart: start, finished: true };
    return { stage, nextDue: end, lastPass: pass, cycleStart: start, nextAt: now + SAME_DAY_GAP_MIN * 60e3 };
  }
  if (today >= end) return { stage, nextDue: end, lastPass: pass, final: pass ? 'pass' : 'fail', cycleStart: start, finished: true };
  let nextDue;
  if (pass) {
    const plan = pretestPlan(Math.max(1, daysBetween(start, end)));
    nextDue = plan.map((d) => addDays(start, d)).find((d) => d > today) || end;
  } else {
    nextDue = addDays(today, 1);
  }
  if (nextDue > end) nextDue = end;
  return { stage, nextDue, lastPass: pass, cycleStart: start };
}

/**
 * 日頃用の復習サイクル（2026-12-15 クリップボードの写真より）
 * 作成日を 0 日目として
 * - 作成した日にまず1回目のテスト
 * - 70%未満：作成日から retry 日目のうち、今日より後でいちばん近い日（1,3,5,8,12,16 日目 = 例 12/2,4,6,9,13,17）
 * - 70%以上：passGap 日後。2回続けて70%以上なら最終チェック日まで出さない
 * - 最終チェック：作成日から finalDay 日目（例 12/1 作成 → 12/20）。どの道すじでもここに集まる
 *   最終チェックで70%以上 → 覚えた（終了）／70%未満 → 間違えた問題を書き出し、苦手リストへ
 * 数字は config/app.dailyCycle で上書きできる
 */
export const DEFAULT_DAILY_CYCLE = { retry: [1, 3, 5, 8, 12, 16], passGap: 7, finalDay: 19, passRate: 0.7 };

export const cycleOf = (cfg) => ({ ...DEFAULT_DAILY_CYCLE, ...(cfg || {}) });

/** 日頃用の最終チェック日 */
export const dailyFinalDay = (set, cfg) => (set.cycleStart ? addDays(set.cycleStart, cycleOf(cfg).finalDay) : null);

/**
 * 日頃用の次の予定
 * 戻り値：nextDue・lastPass・stage（受けた回数）と、最終チェックなら final: 'pass' | 'fail'
 */
export function scheduleDaily(set, score, today, cfg) {
  const c = cycleOf(cfg);
  const start = set.cycleStart || today;
  const final = addDays(start, c.finalDay);
  const pass = score >= c.passRate;
  const stage = (set.stage || 0) + 1;
  if (today >= final) {
    return { stage, nextDue: final, lastPass: pass, final: pass ? 'pass' : 'fail', cycleStart: start };
  }
  let nextDue;
  if (pass) {
    nextDue = set.lastPass ? final : addDays(today, c.passGap);
  } else {
    nextDue = c.retry.map((d) => addDays(start, d)).find((d) => d > today) || final;
  }
  if (nextDue > final) nextDue = final;
  return { stage, nextDue, lastPass: pass, cycleStart: start };
}

/** 受験用：サイクルを覚えたあと、月1回の確認の間隔（日） */
export const MONTHLY_GAP = 30;

/**
 * 受験用（ホワイトボード ③）
 * - まず日頃用と同じ3週間のサイクル（scheduleDaily）
 * - 最終チェック 70%以上 → 月1回の確認へ（monthly）。以降 70%以上なら30日後、未満なら新しいサイクルをやり直す
 * - 最終チェック 70%未満 → 書き出し・苦手リスト・管理者へ通知（cycleFailed）。セットは新しいサイクルでやり直す
 * - 覚えて不要になったら、生徒が自分で消せる（retired）
 */
export function scheduleExam(set, score, today, cfg) {
  const c = cycleOf(cfg);
  const pass = score >= c.passRate;
  const stage = (set.stage || 0) + 1;
  const restart = () => ({ stage, monthly: false, cycleStart: today, lastPass: false, nextDue: addDays(today, c.retry[0]) });
  if (set.monthly) {
    if (pass) return { stage, monthly: true, lastPass: true, nextDue: addDays(today, MONTHLY_GAP), monthlyCount: (set.monthlyCount || 0) + 1 };
    return restart();
  }
  const r = scheduleDaily(set, score, today, cfg);
  if (r.final === 'pass') return { stage, monthly: true, lastPass: true, nextDue: addDays(today, MONTHLY_GAP), cycleStart: r.cycleStart, monthlyCount: 0 };
  if (r.final === 'fail') return { ...restart(), cycleFailed: true };
  return { ...r, monthly: false };
}

/** 作成直後の予定 */
export function initialFor(mode, today, intervals, testDay) {
  if (mode === 'daily') return { stage: 0, nextDue: today, cycleStart: today, lastPass: false };
  // テスト前用も作成した日に1回目
  if (mode === 'pretest') return { stage: 0, nextDue: today, cycleStart: today, lastPass: false };
  // 受験用も日頃用と同じく作成した日に1回目
  return { stage: 0, nextDue: today, cycleStart: today, lastPass: false, monthly: false };
}

/**
 * 復習の結果から次の予定を決める
 * - 日頃用：scheduleDaily（古いセット＝cycleStart がないものは、その日から新しいサイクル）
 * - 受験用：scheduleExam（サイクル → 月1回）
 * - テスト前用：schedulePretest（期日まで。当日は1日で何回か）
 * intervals・passRate は以前の受験用の段階式の名残（今は使わない）
 */
export function scheduleAfter(set, score, today, intervals, passRate, dailyCycle, now = Date.now()) {
  const mode = set.mode || 'daily';
  if (mode === 'exam') return { ...scheduleExam(set, score, today, dailyCycle), graduated: false };
  if (mode === 'pretest') {
    const r = schedulePretest(set, score, today, cycleOf(dailyCycle).passRate, now);
    // テスト前用は期日のあと消えるので、最終チェックで未満でも苦手リストには入れない（書き出しだけ）
    return { ...r, graduated: r.final === 'pass', ...(r.final === 'fail' ? { finalFailed: true, keepOut: true } : {}) };
  }
  const r = scheduleDaily(set, score, today, dailyCycle);
  return { ...r, graduated: r.final === 'pass', ...(r.final === 'fail' ? { finalFailed: true } : {}) };
}

/** 普段の復習の対象か（苦手だけになった・覚えた・期間が終わったものは除く） */
export function isActive(set, today) {
  if ((set.activeCount ?? 1) <= 0) return false;
  if (set.graduated || set.archived || set.finalFailed || set.retired) return false;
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
  // 体験：テスト前用（定期テスト用）の1週間だけ
  if (user?.role === 'trial') return ['pretest'];
  const list = user?.allowedModes;
  return Array.isArray(list) && list.length ? Object.keys(MODES).filter((m) => list.includes(m)) : DEFAULT_ALLOWED_MODES;
}

// ---- 体験（体験会コードで7日間） ----
export const TRIAL_DAYS = 7;
/** 体験で選べるテスト前用の期間（1週間のみ） */
export const TRIAL_PRETEST_DAYS = 7;
/** 体験の期限（登録した時刻から7日） */
export const trialEndsAtFrom = (createdAt) => createdAt + TRIAL_DAYS * 864e5;
/** 体験の残り日数（0なら終わり）。体験でなければ null */
export function trialDaysLeft(user, now = Date.now()) {
  if (user?.role !== 'trial') return null;
  const end = user.trialEndsAt ?? trialEndsAtFrom(user.createdAt ?? now);
  return Math.max(0, Math.ceil((end - now) / 864e5));
}

// ---- 暗記モード（生徒ごとのスイッチ：日常モード／テストモード） ----
/**
 * いまの暗記モード。テストモードの間に登録したものは「テスト前用」（テスト日に向けて詰めて回す）、
 * 日常モードの間は「日頃用」（3週間のサイクル）で登録する。テスト日を過ぎたら自動で日常モードに戻る。
 * 体験はいつもテストモード（1週間）
 */
export function studyModeOf(user, today) {
  if (user?.role === 'trial') return { mode: 'test', until: null };
  if (user?.testModeUntil && user.testModeUntil >= today) return { mode: 'test', until: user.testModeUntil };
  return { mode: 'daily', until: null };
}
/** 暗記モードで登録するときのセットのモード */
export const setModeFor = (studyMode) => (studyMode === 'test' ? 'pretest' : 'daily');
