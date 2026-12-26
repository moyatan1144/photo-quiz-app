import { describe, expect, it } from 'vitest';
import { allowedModesOf, trialDaysLeft, trialEndsAtFrom, TRIAL_DAYS } from './modes.js';

describe('体験（7日間）', () => {
  const now = Date.parse('2026-12-26T03:00:00Z');
  it('使えるのはテスト前用だけ', () => {
    expect(allowedModesOf({ role: 'trial', allowedModes: ['daily', 'exam'] })).toEqual(['pretest']);
    expect(allowedModesOf({ role: 'student' })).toEqual(['daily', 'pretest']);
  });
  it('期限は登録から7日', () => {
    expect(trialEndsAtFrom(now) - now).toBe(TRIAL_DAYS * 864e5);
  });
  it('残り日数', () => {
    const u = { role: 'trial', trialEndsAt: trialEndsAtFrom(now) };
    expect(trialDaysLeft(u, now)).toBe(7);
    expect(trialDaysLeft(u, now + 6.5 * 864e5)).toBe(1);
    expect(trialDaysLeft(u, now + 7 * 864e5)).toBe(0);
    expect(trialDaysLeft(u, now + 30 * 864e5)).toBe(0);
    expect(trialDaysLeft({ role: 'student' }, now)).toBe(null);
  });
});
