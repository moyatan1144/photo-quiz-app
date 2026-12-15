import { describe, it, expect } from 'vitest';
import { computeScore } from './score.js';
import { ruleLevel, rescheduleSet, nextEvent, LEVELS } from './levels.js';
import { fourWeekWindow } from './calendar.js';

describe('実施スコア', () => {
  it('全部やっていれば100', () => {
    const d = Array.from({ length: 14 }, () => ({ dueSets: 2, doneSets: 2, sessions: 2, aborted: 0 }));
    expect(computeScore(d, 0).score).toBe(100);
  });
  it('半分サボり・たまり3・中断ありで下がる', () => {
    const d = Array.from({ length: 14 }, (_, i) => ({ dueSets: 2, doneSets: i % 2 ? 2 : 0, sessions: 1, aborted: i % 7 === 0 ? 1 : 0 }));
    const r = computeScore(d, 3);
    expect(r.score).toBeLessThan(60);
    expect(r.parts.completion).toBe(25);
  });
  it('予定が無ければ評価しない', () => {
    expect(computeScore([{ dueSets: 0, doneSets: 0 }], 0).score).toBeNull();
  });
});

describe('強度', () => {
  const base = { daysToEvent: null, eventTitle: '', score: 75, accuracy: 0.75, targetScore: null };
  it('2週間前で4、5日前で5', () => {
    expect(ruleLevel({ ...base, daysToEvent: 14, eventTitle: '期末' }).level).toBe(4);
    expect(ruleLevel({ ...base, daysToEvent: 3, eventTitle: '期末' }).level).toBe(5);
    expect(ruleLevel(base).level).toBe(3);
  });
  it('スコアが低く予定なしなら軽く', () => {
    expect(ruleLevel({ ...base, score: 30 }).level).toBe(2);
  });
  it('強度を上げると次回日が早まる（今日より前にはしない）', () => {
    const set = { mode: 'exam', nextDue: '2026-12-20', lastDoneDay: '2026-12-06', stage: 3 };
    expect(rescheduleSet(set, LEVELS[4].intervals, '2026-12-10', '2026-12-01')).toBe('2026-12-15');
    expect(rescheduleSet(set, LEVELS[5].intervals, '2026-12-15', '2026-12-01')).toBe('2026-12-15');
    expect(rescheduleSet({ ...set, nextDue: '2026-12-09' }, LEVELS[5].intervals, '2026-12-10', '2026-12-01')).toBe('2026-12-09');
  });
  it('次の予定', () => {
    const e = nextEvent([{ start: '2026-12-01', end: '2026-12-03', title: '済' }, { start: '2026-12-20', end: '2026-12-24', title: '期末' }], '2026-12-06');
    expect(e.title).toBe('期末');
    expect(e.daysTo).toBe(14);
  });
});

describe('4週間カレンダー', () => {
  it('今週の月曜から28日、前後は28日ずつ', () => {
    const w = fourWeekWindow('2026-12-05'); // 土曜
    expect(w).toHaveLength(28);
    expect(w[0]).toBe('2026-11-30');
    expect(w[27]).toBe('2026-12-27');
    expect(fourWeekWindow('2026-12-05', 1)[0]).toBe('2026-12-28');
    expect(fourWeekWindow('2026-12-05', -1)[0]).toBe('2026-11-02');
    expect(fourWeekWindow('2026-11-30')[0]).toBe('2026-11-30'); // 月曜はその日から
  });
});
