import { describe, it, expect } from 'vitest';
import { availableModes, gradeAt, scheduleAfter, initialFor, isActive, clampTestDay } from './modes.js';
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
  it('日頃用：最後の段階で合格したら覚えた＝終わり', () => {
    expect(scheduleAfter({ mode: 'daily', stage: 3 }, 1, t, I, 0.7)).toMatchObject({ stage: 4, graduated: false });
    expect(scheduleAfter({ mode: 'daily', stage: 4 }, 1, t, I, 0.7)).toMatchObject({ graduated: true });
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
    expect(initialFor('daily', t, I).nextDue).toBe('2026-12-15');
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
