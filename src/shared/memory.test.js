import { describe, it, expect } from 'vitest';
import { recordAnswer, memoryLevel, backToDigital, levelCounts } from './memory.js';

const play = (results, q = { missCount: 0, correctCount: 0, weak: false }) =>
  results.reduce((s, ok) => ({ ...s, ...recordAnswer(s, ok, { weakThreshold: 5, superWeakMiss: 3 }) }), q);

describe('暗記の評価（5段階）', () => {
  it('まだ解いていなければ評価なし', () => expect(memoryLevel({})).toBe(null));
  it('3回つづけて正解で 1 覚えた', () => expect(memoryLevel(play([false, true, true, true]))).toBe(1));
  it('正答率80%以上で最後が正解なら 2', () => expect(memoryLevel(play([true, true, false, true, true]))).toBe(2));
  it('半分くらいなら 3', () => expect(memoryLevel(play([true, false, true, false]))).toBe(3));
  it('ほとんど間違えるなら 4', () => expect(memoryLevel(play([false, false, true, false]))).toBe(4));
  it('以前のデータ（直近の記録なし）は累計から', () => {
    expect(memoryLevel({ correctCount: 9, missCount: 1 })).toBe(2);
    expect(memoryLevel({ correctCount: 1, missCount: 4 })).toBe(4);
  });
});

describe('苦手 → 超苦手（アナログへ）', () => {
  it('累計5回ミスで苦手（評価4）', () => {
    const q = play([false, false, false, false, false]);
    expect(q).toMatchObject({ weak: true, superWeak: false, weakMiss: 0 });
    expect(memoryLevel(q)).toBe(4);
  });
  it('苦手に入ってからさらに3回ミスで超苦手（評価5）', () => {
    const q = play([false, false, false, false, false, false, true, false, false]);
    expect(q).toMatchObject({ weak: true, superWeak: true, weakMiss: 3 });
    expect(memoryLevel(q)).toBe(5);
  });
  it('苦手でも3回つづけて正解したら苦手から外れる', () => {
    const q = play([false, false, false, false, false, true, true, true]);
    expect(q.weak).toBe(false);
    expect(memoryLevel(q)).toBe(1);
  });
  it('超苦手は正解しても自動では戻らない（ノートで覚えてから戻す）', () => {
    const q = play([false, false, false, false, false, false, false, false, true, true, true]);
    expect(q.superWeak).toBe(true);
    const back = { ...q, ...backToDigital() };
    expect(back).toMatchObject({ weak: true, superWeak: false, weakMiss: 0 });
    expect(memoryLevel(back)).toBe(4);
  });
  it('件数の集計', () => {
    expect(levelCounts([{}, { superWeak: true, weak: true }, { recent: [true, true, true] }])).toMatchObject({ 1: 1, 5: 1, none: 1 });
  });
});
