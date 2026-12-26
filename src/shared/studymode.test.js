import { describe, expect, it } from 'vitest';
import { setModeFor, studyModeOf } from './modes.js';

describe('暗記モード（日常／テスト）', () => {
  it('テスト日までがテストモード、過ぎたら日常モード', () => {
    expect(studyModeOf({ role: 'student' }, '2026-12-26')).toEqual({ mode: 'daily', until: null });
    expect(studyModeOf({ role: 'student', testModeUntil: '2027-01-08' }, '2026-12-26')).toEqual({ mode: 'test', until: '2027-01-08' });
    expect(studyModeOf({ role: 'student', testModeUntil: '2027-01-08' }, '2027-01-08').mode).toBe('test');
    expect(studyModeOf({ role: 'student', testModeUntil: '2027-01-08' }, '2027-01-09').mode).toBe('daily');
    expect(studyModeOf({ role: 'student', testModeUntil: null }, '2026-12-26').mode).toBe('daily');
  });
  it('体験はいつもテストモード', () => {
    expect(studyModeOf({ role: 'trial' }, '2026-12-26').mode).toBe('test');
  });
  it('登録のモード', () => {
    expect(setModeFor('test')).toBe('pretest');
    expect(setModeFor('daily')).toBe('daily');
  });
});
