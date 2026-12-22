// 4択テストの採点・選択肢・出題数の調整（アプリから使う。テストは quiz.test.js）
import { dailyFinalDay, SAME_DAY_ROUNDS } from './modes.js';

/** これ以上かかって正解したら △ */
export const SLOW_SEC = 6;

/** 採点の基準（テスト前に表示する） */
export const GRADING = [
  { mark: '○', label: `${SLOW_SEC}秒以内に正解`, point: 1 },
  { mark: '△', label: `正解だけど${SLOW_SEC}秒以上かかった`, point: 0.5 },
  { mark: '×', label: '不正解', point: 0 },
];

/**
 * 1問の採点：'o'（○）／'t'（△）／'x'（×）
 * △は点数では0.5点、覚えたかどうかの判定（苦手リストなど）では不正解として扱う
 */
export function grade(correct, sec, slowSec = SLOW_SEC) {
  if (!correct) return 'x';
  return sec >= slowSec ? 't' : 'o';
}

/** 覚えたかどうかの判定に使う正誤（○だけが正解） */
export const isRemembered = (mark) => mark === 'o';

/** 点数：○=1、△=0.5、×=0。rate は 0〜1 */
export function tally(marks) {
  const o = marks.filter((m) => m === 'o').length;
  const t = marks.filter((m) => m === 't').length;
  const x = marks.filter((m) => m === 'x').length;
  const total = marks.length;
  const points = o + t * 0.5;
  return { o, t, x, total, points, rate: total ? points / total : 0 };
}

const norm = (s) => String(s ?? '').normalize('NFKC').replace(/\s/g, '').toLowerCase();

/** 配列を混ぜる（rand を渡すと結果を固定できる） */
export function shuffled(arr, rand = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * 4択の選択肢（正解1つ＋まちがい3つ、順番はばらばら）
 * まちがいは AI が作ったもの（q.choices）を使い、足りなければ同じテストのほかの問題の答えで補う
 * 別解（「/」区切り）は最初のものを正解として表示する
 */
export function makeChoices(q, pool = [], rand = Math.random, n = 4) {
  const correct = String(q.answer).split('/')[0].trim();
  const answers = new Set(String(q.answer).split('/').map(norm));
  const seen = new Set([norm(correct)]);
  const wrong = [];
  const add = (c) => {
    const s = String(c ?? '').trim();
    const k = norm(s);
    if (!s || seen.has(k) || answers.has(k) || wrong.length >= n - 1) return;
    seen.add(k);
    wrong.push(s);
  };
  (q.choices || []).forEach(add);
  shuffled(pool.filter((p) => p.id !== q.id).map((p) => String(p.answer).split('/')[0]), rand).forEach(add);
  return shuffled([correct, ...wrong], rand);
}

/** 選んだ選択肢が正解か（別解も正解） */
export function isChoiceCorrect(q, choice) {
  return String(q.answer).split('/').map(norm).includes(norm(choice));
}

/** 出題数の下限（問題がこれより少なければ全部） */
export const MIN_COUNT = 10;

/**
 * 次回の出題数を決める
 * - 全部○（満点）：2/3 に減らす（例 30 → 20 → 14 → 10）
 * - 90%以上：同じ数
 * - 70%以上：2割増やす
 * - 70%未満：全部に戻す
 * total：そのテストの問題数、asked：今回出した数
 */
export function nextCount(total, asked, t) {
  const min = Math.min(total, MIN_COUNT);
  let n;
  if (t.total > 0 && t.o === t.total) n = Math.round(asked * 2 / 3);
  else if (t.rate >= 0.9) n = asked;
  else if (t.rate >= 0.7) n = Math.ceil(asked * 1.2);
  else n = total;
  return Math.max(min, Math.min(total, n));
}

/**
 * 出題する問題を選ぶ（順番はばらばら）
 * 前回○でなかった問題・まだ出していない問題を優先し、次に前回出したのが古い順
 */
export function pickQuestions(questions, count, rand = Math.random) {
  if (!count || count >= questions.length) return shuffled(questions, rand);
  const prio = (q) => (q.lastMark === 'o' ? 1 : 0);
  const ranked = shuffled(questions, rand).sort((a, b) => prio(a) - prio(b) || (a.lastAskedAt || 0) - (b.lastAskedAt || 0));
  return shuffled(ranked.slice(0, count), rand);
}

/** 最終チェック（日頃用・受験用のサイクル最終日・テスト前用の期日・当日の最後の回）の日は全部出す */
export function isFinalCheck(set, today, dailyCycle) {
  if (!set) return false;
  const mode = set.mode || 'daily';
  if (mode === 'pretest') {
    if (!set.testDay) return false;
    if (set.cycleStart === set.testDay) return (set.stage || 0) + 1 >= SAME_DAY_ROUNDS;
    return today >= set.testDay;
  }
  if (set.monthly) return false;
  const d = dailyFinalDay(set, dailyCycle);
  return !!d && today >= d;
}

/** 全部出す日（最終チェック・受験用の月1回の確認）。この日は問題数を減らさない */
export const isFullCheck = (set, today, dailyCycle) => !!set?.monthly || isFinalCheck(set, today, dailyCycle);

/**
 * 選択肢の数：タイミングで難しくする
 * ふだん 4択 → 最終チェック 6択 → 受験用の月1回の確認 8択
 */
export function choiceCount(set, today, dailyCycle) {
  if (set?.monthly) return 8;
  if (isFinalCheck(set, today, dailyCycle)) return 6;
  return 4;
}

// ---- 1日の量の目安（ホワイトボード：日頃用は30分くらい、受験用は最大1時間） ----
export const DAY_BUDGET_MIN = { normal: 30, exam: 60 };
/** 1問にかかる時間の初期値（考える＋答えを見る＋次へ） */
export const DEFAULT_SEC_PER_Q = 10;

/** その生徒の1問あたりの時間（最近の4択テストから。データが無ければ初期値） */
export function secPerQuestion(attempts = []) {
  const xs = attempts
    .filter((a) => !a.aborted && a.marks && a.total > 0 && a.durationSec > 0)
    .slice(0, 10)
    .map((a) => a.durationSec / a.total)
    .sort((a, b) => a - b);
  if (!xs.length) return DEFAULT_SEC_PER_Q;
  const mid = xs[Math.floor(xs.length / 2)];
  return Math.min(30, Math.max(5, mid));
}

/**
 * 今日の量を決める。items：{ id, total（出せる問題数）, planned（いつもの出題数）, fixed（最終チェックなど減らせない） }
 * 目安（30分。受験用が入る日は60分）を超えそうなら、減らせるセットの問題数を同じ割合で減らす（1セット最低5問）
 * 戻り値：{ counts: {id: 問題数}, minutes: 目安の分, budget, reduced }
 */
export function planDay(items, secPerQ = DEFAULT_SEC_PER_Q, budgetMin = DAY_BUDGET_MIN.normal) {
  const counts = Object.fromEntries(items.map((i) => [i.id, Math.min(i.total, i.planned || i.total)]));
  const sum = () => Object.values(counts).reduce((a, b) => a + b, 0);
  const budgetQ = Math.floor((budgetMin * 60) / secPerQ);
  let reduced = false;
  if (sum() > budgetQ) {
    const fixed = items.filter((i) => i.fixed).reduce((a, i) => a + counts[i.id], 0);
    const flex = items.filter((i) => !i.fixed);
    const flexSum = flex.reduce((a, i) => a + counts[i.id], 0);
    const ratio = Math.max(0, (budgetQ - fixed) / flexSum);
    for (const i of flex) {
      const floor = Math.min(counts[i.id], 5);
      const n = Math.max(floor, Math.floor(counts[i.id] * ratio));
      if (n < counts[i.id]) { counts[i.id] = n; reduced = true; }
    }
  }
  return { counts, minutes: Math.ceil((sum() * secPerQ) / 60), budget: budgetMin, reduced };
}
