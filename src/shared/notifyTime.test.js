import { describe, it, expect } from 'vitest';
import { slotToSend, slotKey } from './notifyTime.js';

const T = '2026-12-25';
describe('通知を送る時刻', () => {
  it('設定した時刻ちょうどでなくても、4時間以内の実行なら送る', () => {
    expect(slotToSend([7, 19], 7, null, T)).toBe(7);
    expect(slotToSend([7, 19], 8, null, T)).toBe(7);   // 8:56 の実行
    expect(slotToSend([7, 19], 10, null, T)).toBe(7);
    expect(slotToSend([7, 19], 11, null, T)).toBe(null); // 4時間すぎ
    expect(slotToSend([7, 19], 20, null, T)).toBe(19);
  });
  it('同じ時刻の分は1回だけ', () => {
    expect(slotToSend([7, 19], 9, slotKey(T, 7), T)).toBe(null);
    expect(slotToSend([7, 19], 19, slotKey(T, 7), T)).toBe(19);
    expect(slotToSend([7, 19], 20, slotKey(T, 19), T)).toBe(null);
  });
  it('前の日に送ったキーは関係ない', () => {
    expect(slotToSend([7], 8, slotKey('2026-12-24', 19), T)).toBe(7);
  });
  it('22時以降は送らない・時刻より前は送らない', () => {
    expect(slotToSend([19, 21], 22, null, T)).toBe(null);
    expect(slotToSend([19], 18, null, T)).toBe(null);
    expect(slotToSend([], 8, null, T)).toBe(null);
  });
  it('近い時刻が続くときは新しいほうの分として1回', () => {
    expect(slotToSend([7, 8], 9, null, T)).toBe(8);
    expect(slotToSend([7, 8], 9, slotKey(T, 8), T)).toBe(null);
  });
});
