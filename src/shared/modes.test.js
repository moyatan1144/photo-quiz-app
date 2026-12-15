import { describe, it, expect } from 'vitest';
import { scheduleDaily, dailyFinalDay, availableModes, gradeAt, scheduleAfter, initialFor, isActive, clampTestDay } from './modes.js';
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
  it('受験用：覚えても終わらず30日ごとに回し続ける', () => {
    expect(scheduleAfter({ mode: 'exam', stage: 4 }, 1, t, I, 0.7)).toEqual({ stage: 4, nextDue: '2027-01-13', graduated: false });
  });
  it('不合格は翌日', () => {
    expect(scheduleAfter({ mode: 'exam', stage: 4 }, 0.5, t, I, 0.7).nextDue).toBe('2026-12-15');
  });
  it('テスト前用：期間内で回し、テスト日を超えない', () => {
    const set = { mode: 'pretest', stage: 2, testDay: '2026-12-16' };
    expect(scheduleAfter(set, 1, t, I, 0.7)).toMatchObject({ stage: 3, nextDue: '2026-12-16' });
    expect(scheduleAfter({ ...set, stage: 0 }, 1, t, I, 0.7).nextDue).toBe('2026-12-15');
    expect(scheduleAfter(set, 1, '2026-12-16', I, 0.7).finished).toBe(true);
  });
  it('テスト前用の作成：明日から。テスト日が明日ならその日', () => {
    expect(initialFor('pretest', t, I, '2026-12-15').nextDue).toBe('2026-12-15');
    expect(initialFor('daily', t, I)).toMatchObject({ nextDue: t, cycleStart: t });
  });
  it('期間は1日〜2週間', () => {
    expect(clampTestDay(t, '2026-12-14')).toBe('2026-12-15');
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
