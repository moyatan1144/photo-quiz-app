import { AppConfig } from './config';
import { addDays } from './date';
import { recordAnswer } from '../shared/memory.js';

export interface SetSchedule {
  stage: number;
  nextDue: string;
}

/** 新しく作った問題セットは翌日の復習リストへ */
export function initialSchedule(today: string, cfg: AppConfig): SetSchedule {
  return { stage: 0, nextDue: addDays(today, cfg.intervals[0]) };
}

/**
 * 復習結果から次回の予定を決める。
 * - 正解率 >= passRate：段階を1つ進め、その段階の日数後（例: 3日後 → 1週間後 → …）
 * - それ未満：段階を最初に戻し、翌日もう一度
 */
export function nextSchedule(current: SetSchedule, score: number, today: string, cfg: AppConfig): SetSchedule {
  if (score >= cfg.passRate) {
    const stage = Math.min(current.stage + 1, cfg.intervals.length - 1);
    return { stage, nextDue: addDays(today, cfg.intervals[stage]) };
  }
  return { stage: 0, nextDue: addDays(today, cfg.intervals[0]) };
}

export interface QuestionStats {
  missCount: number;
  correctCount: number;
  weak: boolean;
  recent?: boolean[];
  weakMiss?: number;
  superWeak?: boolean;
}

/** 1問の結果を反映（苦手・超苦手の判定は src/shared/memory.js） */
export function applyAnswer(q: QuestionStats, correct: boolean, cfg: AppConfig): Required<QuestionStats> {
  return recordAnswer(q, correct, cfg) as Required<QuestionStats>;
}

export function isDue(s: { nextDue: string }, today: string): boolean {
  return s.nextDue <= today;
}

/** 入力式の自動採点：全角半角・空白・大小文字・句読点の差は無視 */
export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s　、。,.・「」『』()（）]/g, '');
}

export function isCorrectInput(input: string, answer: string): boolean {
  const n = normalizeAnswer(input);
  if (!n) return false;
  // 「/」区切りで別解を許可（例: 徳川家康/家康）
  return answer.split(/[\/／]/).some((a) => normalizeAnswer(a) === n);
}

export function shuffle<T>(arr: T[], rand: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
