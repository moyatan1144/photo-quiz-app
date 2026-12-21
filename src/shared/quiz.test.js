import { describe, expect, it } from 'vitest';
import { grade, isRemembered, tally, makeChoices, isChoiceCorrect, nextCount, pickQuestions, isFinalCheck } from './quiz.js';

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

describe('採点', () => {
  it('6秒未満の正解は○、6秒以上の正解は△、不正解は×', () => {
    expect(grade(true, 2.5)).toBe('o');
    expect(grade(true, 5.99)).toBe('o');
    expect(grade(true, 6)).toBe('t');
    expect(grade(false, 1)).toBe('x');
  });
  it('△は0.5点、覚えた判定では不正解', () => {
    const t = tally(['o', 'o', 't', 'x']);
    expect(t).toMatchObject({ o: 2, t: 1, x: 1, total: 4, points: 2.5 });
    expect(t.rate).toBe(0.625);
    expect(isRemembered('t')).toBe(false);
    expect(isRemembered('o')).toBe(true);
  });
});

describe('4択', () => {
  const pool = [
    { id: 'a', answer: '徳川家康' }, { id: 'b', answer: '徳川家光' },
    { id: 'c', answer: '徳川吉宗' }, { id: 'd', answer: '松平定信' }, { id: 'e', answer: '水野忠邦' },
  ];
  it('AIのまちがい選択肢を使い、正解を1つだけ含む4つ', () => {
    const c = makeChoices({ id: 'a', answer: '徳川家康', choices: ['織田信長', '豊臣秀吉', '徳川家康', '足利尊氏'] }, pool);
    expect(c).toHaveLength(4);
    expect(c).toContain('徳川家康');
    expect(c.filter((x) => x === '徳川家康')).toHaveLength(1);
    expect(c).toEqual(expect.arrayContaining(['織田信長', '豊臣秀吉', '足利尊氏']));
  });
  it('選択肢が無ければほかの問題の答えで補う', () => {
    const c = makeChoices(pool[2], pool);
    expect(c).toHaveLength(4);
    expect(c).toContain('徳川吉宗');
  });
  it('別解はどれを選んでも正解・表示は最初の答え', () => {
    const q = { id: 'x', answer: 'イギリス/英国', choices: ['フランス', 'ドイツ', '英国', 'イタリア'] };
    const c = makeChoices(q, []);
    expect(c).toContain('イギリス');
    expect(c).not.toContain('英国');
    expect(isChoiceCorrect(q, '英国')).toBe(true);
    expect(isChoiceCorrect(q, 'ドイツ')).toBe(false);
  });
});

describe('出題数', () => {
  it('満点なら減らす（30→20）、下限は10', () => {
    expect(nextCount(30, 30, tally(Array(30).fill('o')))).toBe(20);
    expect(nextCount(30, 20, tally(Array(20).fill('o')))).toBe(13);
    expect(nextCount(30, 13, tally(Array(13).fill('o')))).toBe(10);
    expect(nextCount(8, 8, tally(Array(8).fill('o')))).toBe(8);
  });
  it('△があると満点ではない。90%以上は同じ数', () => {
    expect(nextCount(30, 20, tally([...Array(19).fill('o'), 't']))).toBe(20);
  });
  it('70%以上は2割増やす、70%未満は全部に戻す', () => {
    expect(nextCount(30, 20, tally([...Array(15).fill('o'), ...Array(5).fill('x')]))).toBe(24);
    expect(nextCount(30, 20, tally([...Array(10).fill('o'), ...Array(10).fill('x')]))).toBe(30);
  });
  it('前回○でなかった問題・まだ出していない問題を優先', () => {
    const qs = [
      { id: '1', lastMark: 'o', lastAskedAt: 5 }, { id: '2', lastMark: 'x', lastAskedAt: 5 },
      { id: '3', lastMark: 't', lastAskedAt: 5 }, { id: '4' }, { id: '5', lastMark: 'o', lastAskedAt: 1 },
    ];
    const ids = pickQuestions(qs, 4, seq(0.3, 0.7, 0.1, 0.9)).map((q) => q.id).sort();
    expect(ids).toEqual(['2', '3', '4', '5']);
  });
});

describe('最終チェックは全部出す', () => {
  it('日頃用は作成日+19日、テスト前用は期日', () => {
    expect(isFinalCheck({ mode: 'daily', cycleStart: '2026-12-01' }, '2026-12-20', {})).toBe(true);
    expect(isFinalCheck({ mode: 'daily', cycleStart: '2026-12-01' }, '2026-12-19', {})).toBe(false);
    expect(isFinalCheck({ mode: 'pretest', testDay: '2026-12-25' }, '2026-12-25', {})).toBe(true);
    expect(isFinalCheck({ mode: 'exam' }, '2026-12-25', {})).toBe(false);
  });
});
