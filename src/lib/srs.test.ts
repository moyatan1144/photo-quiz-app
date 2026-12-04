import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG as cfg } from './config';
import { initialSchedule, nextSchedule, applyAnswer, isCorrectInput } from './srs';
import { addDays, todayJST } from './date';

describe('スケジュール', () => {
  const t = '2026-12-04';
  it('作成したら翌日', () => {
    expect(initialSchedule(t, cfg)).toEqual({ stage: 0, nextDue: '2026-12-05' });
  });
  it('70%以上で3日後→1週間後', () => {
    const s1 = nextSchedule({ stage: 0, nextDue: t }, 0.7, t, cfg);
    expect(s1).toEqual({ stage: 1, nextDue: addDays(t, 3) });
    const s2 = nextSchedule(s1, 1, t, cfg);
    expect(s2).toEqual({ stage: 2, nextDue: addDays(t, 7) });
  });
  it('70%未満なら翌日に戻る', () => {
    expect(nextSchedule({ stage: 3, nextDue: t }, 0.69, t, cfg)).toEqual({ stage: 0, nextDue: addDays(t, 1) });
  });
  it('最後の段階で止まる', () => {
    expect(nextSchedule({ stage: 4, nextDue: t }, 1, t, cfg).stage).toBe(4);
  });
  it('月末をまたぐ', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
  it('JSTの日付', () => {
    // UTC 2026-12-04 15:30 は JST 12-05 00:30
    expect(todayJST(Date.UTC(2026, 11, 4, 15, 30))).toBe('2026-12-05');
  });
});

describe('苦手リスト', () => {
  it('5回ミスで苦手', () => {
    let q = { missCount: 0, correctCount: 0, weak: false };
    for (let i = 0; i < 4; i++) q = applyAnswer(q, false, cfg);
    expect(q.weak).toBe(false);
    q = applyAnswer(q, false, cfg);
    expect(q.weak).toBe(true);
    q = applyAnswer(q, true, cfg);
    expect(q.weak).toBe(true);
  });
});

describe('入力採点', () => {
  it('表記ゆれを許容', () => {
    expect(isCorrectInput(' ＡＢＣ ', 'abc')).toBe(true);
    expect(isCorrectInput('家康', '徳川家康/家康')).toBe(true);
    expect(isCorrectInput('', 'a')).toBe(false);
    expect(isCorrectInput('信長', '家康')).toBe(false);
  });
});
