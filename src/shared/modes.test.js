import { describe, it, expect } from 'vitest';
import { scheduleDaily, dailyFinalDay, schedulePretest, pretestPlan, availableModes, gradeAt, scheduleAfter, initialFor, isActive, clampTestDay } from './modes.js';
import { rescheduleSet, LEVELS } from './levels.js';

const I = [1, 3, 7, 14, 30];

describe('学年と使えるモード', () => {
  const u = (grade, gradeYear) => ({ grade, gradeYear });
  it('4月に進級する', () => {
    expect(gradeAt(u(10, 2026), '2027-03-31')).toBe(10);
    expect(gradeAt(u(10, 2026), '2027-04-01')).toBe(11);
  });
  it('高1の4月：日頃用・テスト前用', () => {
    expect(availableModes(u(10, 2026), '2026-04-10')).toEqual(['daily', 'pretest']);
  });
  it('高2の11月から受験用が使える', () => {
    expect(availableModes(u(11, 2026), '2026-10-31')).not.toContain('exam');
    expect(availableModes(u(11, 2026), '2026-11-01')).toContain('exam');
  });
  it('高3の8月：日頃用は終わり、受験用は使える', () => {
    expect(availableModes(u(12, 2026), '2026-07-31')).toContain('daily');
    expect(availableModes(u(12, 2026), '2026-08-01')).toEqual(['pretest', 'exam']);
  });
  it('高3の3月まで受験用、卒業後は制限なし', () => {
    expect(availableModes(u(12, 2026), '2027-03-31')).toEqual(['pretest', 'exam']);
    expect(availableModes(u(12, 2026), '2027-04-01')).toEqual(['daily', 'pretest', 'exam']);
  });
  it('中学生・未設定は制限なし', () => {
    expect(availableModes(u(9, 2026), '2026-12-14')).toHaveLength(3);
    expect(availableModes({}, '2026-12-14')).toHaveLength(3);
  });
});

describe('モード別の復習サイクル', () => {
  const t = '2026-12-14';
  it('日頃用：古いセット（cycleStart なし）はその日から新しいサイクル', () => {
    expect(scheduleAfter({ mode: 'daily', stage: 4 }, 1, t, I, 0.7)).toMatchObject({ cycleStart: t, nextDue: '2026-12-21', graduated: false });
  });
  it('受験用の古いセット（cycleStart なし）もその日から新しいサイクル', () => {
    expect(scheduleAfter({ mode: 'exam', stage: 4 }, 1, t, I, 0.7)).toMatchObject({ cycleStart: t, nextDue: '2026-12-21', monthly: false, graduated: false });
    expect(scheduleAfter({ mode: 'exam', stage: 4 }, 0.5, t, I, 0.7).nextDue).toBe('2026-12-15');
  });
  it('テスト前用の作成：作成した日に1回目', () => {
    expect(initialFor('pretest', t, I, '2026-12-21')).toMatchObject({ nextDue: t, cycleStart: t });
  });
  it('期間は当日〜2週間', () => {
    expect(clampTestDay(t, '2026-12-13')).toBe('2026-12-14');
    expect(clampTestDay(t, '2026-12-14')).toBe('2026-12-14');
    expect(clampTestDay(t, '2027-01-30')).toBe('2026-12-28');
  });
  it('テスト日が過ぎたら消える・覚えたものは出ない', () => {
    expect(isActive({ mode: 'pretest', testDay: '2026-12-13' }, t)).toBe(false);
    expect(isActive({ mode: 'pretest', testDay: '2026-12-14' }, t)).toBe(true);
    expect(isActive({ mode: 'daily', graduated: true }, t)).toBe(false);
  });
  it('強度を変えてもテスト前用の予定は動かさない', () => {
    expect(rescheduleSet({ mode: 'pretest', nextDue: '2026-12-16', stage: 1 }, LEVELS[5].intervals, t, '2026-12-10')).toBe('2026-12-16');
  });
});

import { allowedModesOf } from './modes.js';
describe('モードの権限', () => {
  it('未設定は日頃用・テスト前用', () => {
    expect(allowedModesOf({})).toEqual(['daily', 'pretest']);
  });
  it('管理者が許可したものだけ（並びは固定）', () => {
    expect(allowedModesOf({ allowedModes: ['exam', 'daily'] })).toEqual(['daily', 'exam']);
    expect(allowedModesOf({ allowedModes: ['exam'] })).toEqual(['exam']);
  });
});

// 写真の例：12/1(月)に作成 → 最終チェック 12/20(土)
describe('日頃用の復習サイクル（写真の例）', () => {
  const start = '2026-12-01';
  /** 結果の並び（true=70%以上）をたどって、受ける日を順に返す */
  function walk(results) {
    let set = { mode: 'daily', cycleStart: start, stage: 0, lastPass: false };
    let day = start;
    const days = [day];
    for (const ok of results) {
      const r = scheduleDaily(set, ok ? 0.8 : 0.5, day);
      if (r.final) { days.push(r.final); break; }
      set = { ...set, ...r };
      day = r.nextDue;
      days.push(day.slice(8).replace(/^0/, ''));
    }
    return days.slice(1).join(',');
  }
  it('70%以上 → 1週間後、2回続けて70%以上 → 最終チェック', () => {
    expect(walk([true, true, true])).toBe('8,20,pass');
  });
  it('70%未満が続くと 2→4→6→9→13→17→20', () => {
    expect(walk([false, false, false, false, false, false, false, false])).toBe('2,4,6,9,13,17,20,fail');
  });
  it('途中で合格すると7日後（2→9、4→11、6→13）、続けて合格で20へ', () => {
    expect(walk([false, true, true, true])).toBe('2,9,20,pass');
    expect(walk([false, false, true, true, true])).toBe('2,4,11,20,pass');
    expect(walk([false, false, false, true, true, false])).toBe('2,4,6,13,20,fail');
    expect(walk([false, false, false, false, false, false, true, true])).toBe('2,4,6,9,13,17,20,pass');
  });
  it('合格のあと不合格なら、次のやり直しの日（8で不合格 → 9）', () => {
    expect(walk([true, false])).toBe('8,9');
  });
  it('遅れて受けても、最終チェック日は動かない', () => {
    const r = scheduleDaily({ cycleStart: start, stage: 3, lastPass: false }, 0.8, '2026-12-16');
    expect(r.nextDue).toBe('2026-12-20');
    expect(dailyFinalDay({ cycleStart: start })).toBe('2026-12-20');
  });
  it('最終チェックで70%未満は書き出し＋苦手へ（復習から外れる）', () => {
    const r = scheduleAfter({ mode: 'daily', cycleStart: start }, 0.5, '2026-12-20', I, 0.9);
    expect(r).toMatchObject({ finalFailed: true, graduated: false });
    expect(isActive({ mode: 'daily', finalFailed: true }, '2026-12-21')).toBe(false);
  });
  it('合格ラインは強度に関係なく70%', () => {
    expect(scheduleAfter({ mode: 'daily', cycleStart: start }, 0.75, '2026-12-01', I, 0.9).nextDue).toBe('2026-12-08');
  });
});

describe('テスト前用：○日で覚える', () => {
  const start = '2026-12-01';
  function walk(days, results) {
    let set = { mode: 'pretest', cycleStart: start, testDay: `2026-12-${String(1 + days).padStart(2, '0')}`, stage: 0 };
    let day = start; const out = [];
    for (const ok of results) {
      const r = scheduleAfter(set, ok ? 0.8 : 0.5, day, I, 0.7);
      if (r.final) { out.push(r.final); break; }
      set = { ...set, ...r }; day = r.nextDue; out.push(Number(day.slice(8)));
    }
    return out.join(',');
  }
  it('予定日：1週間=1,2,4,6,7 日目／2週間=1,2,4,6,9,12,14 日目／3日=1,2,3 日目', () => {
    expect(pretestPlan(7)).toEqual([1, 2, 4, 6, 7]);
    expect(pretestPlan(14)).toEqual([1, 2, 4, 6, 9, 12, 14]);
    expect(pretestPlan(3)).toEqual([1, 2, 3]);
  });
  it('1週間で覚える：全部合格なら 2,3,5,7,8(期日) → 覚えた', () => {
    expect(walk(7, Array(7).fill(true))).toBe('2,3,5,7,8,pass');
  });
  it('70%未満なら翌日もう一度、そのあと予定に戻る', () => {
    expect(walk(7, [true, false, true, true, true, true, true])).toBe('2,3,5,7,8,pass');
    expect(walk(7, [true, true, false, true, true, true, true])).toBe('2,3,4,5,7,8,pass');
  });
  it('期日の最終チェックで未満なら書き出しだけ（苦手リストには入れない）', () => {
    const r = scheduleAfter({ mode: 'pretest', cycleStart: start, testDay: '2026-12-08' }, 0.5, '2026-12-08', I, 0.7);
    expect(r).toMatchObject({ final: 'fail', finalFailed: true, keepOut: true });
  });
});

import { scheduleExam, MONTHLY_GAP } from './modes.js';
describe('受験用：3週間のサイクル → 月1回', () => {
  const start = '2026-12-01';
  const C = {};
  it('作成した日に1回目', () => {
    expect(initialFor('exam', start, I)).toMatchObject({ nextDue: start, cycleStart: start, monthly: false });
  });
  it('サイクルの途中は日頃用と同じ', () => {
    expect(scheduleExam({ mode: 'exam', cycleStart: start }, 0.8, start, C)).toMatchObject({ nextDue: '2026-12-08', monthly: false });
    expect(scheduleExam({ mode: 'exam', cycleStart: start }, 0.5, start, C)).toMatchObject({ nextDue: '2026-12-02' });
  });
  it('最終チェック合格 → 30日後から月1回', () => {
    const r = scheduleExam({ mode: 'exam', cycleStart: start }, 0.8, '2026-12-20', C);
    expect(r).toMatchObject({ monthly: true, nextDue: '2027-01-19', monthlyCount: 0 });
    expect(MONTHLY_GAP).toBe(30);
  });
  it('月1回で合格 → また30日後、不合格 → 新しいサイクル（翌日から）', () => {
    expect(scheduleExam({ mode: 'exam', monthly: true, monthlyCount: 1 }, 0.9, '2027-01-19', C)).toMatchObject({ monthly: true, nextDue: '2027-02-18', monthlyCount: 2 });
    expect(scheduleExam({ mode: 'exam', monthly: true }, 0.5, '2027-01-19', C)).toMatchObject({ monthly: false, cycleStart: '2027-01-19', nextDue: '2027-01-20' });
  });
  it('最終チェック不合格 → 通知（cycleFailed）して新しいサイクル。セットは続く', () => {
    const r = scheduleAfter({ mode: 'exam', cycleStart: start }, 0.5, '2026-12-20', I, 0.7);
    expect(r).toMatchObject({ cycleFailed: true, monthly: false, cycleStart: '2026-12-20', nextDue: '2026-12-21', graduated: false });
    expect(r.finalFailed).toBeUndefined();
  });
  it('覚えて消した（retired）ものは出ない', () => {
    expect(isActive({ mode: 'exam', retired: true }, start)).toBe(false);
  });
});

import { SAME_DAY_GAP_MIN } from './modes.js';
describe('テスト前用：当日（1日で覚える）', () => {
  const d = '2026-12-10';
  const set = { mode: 'pretest', cycleStart: d, testDay: d };
  const now = Date.parse('2026-12-10T10:00:00+09:00');
  it('1・2回目は時間をあけてもう一度（同じ日）', () => {
    const r = scheduleAfter({ ...set, stage: 0 }, 0.9, d, I, 0.7, {}, now);
    expect(r).toMatchObject({ stage: 1, nextDue: d, nextAt: now + SAME_DAY_GAP_MIN * 60e3 });
    expect(r.final).toBeUndefined();
  });
  it('3回目で70%以上なら覚えた', () => {
    expect(scheduleAfter({ ...set, stage: 2 }, 0.8, d, I, 0.7, {}, now)).toMatchObject({ final: 'pass', graduated: true });
  });
  it('3回目が未満なら続ける。5回目も未満なら書き出し', () => {
    expect(scheduleAfter({ ...set, stage: 2 }, 0.5, d, I, 0.7, {}, now).final).toBeUndefined();
    expect(scheduleAfter({ ...set, stage: 4 }, 0.5, d, I, 0.7, {}, now)).toMatchObject({ final: 'fail', finalFailed: true, keepOut: true });
  });
});
