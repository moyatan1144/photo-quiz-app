import { describe, expect, it } from 'vitest';
import { parseExtracted } from './ocr';

describe('parseExtracted', () => {
  it('セクションごとに読み、空の問題は捨てる', () => {
    const r = parseExtracted('```json\n{"subject":"社会","blank":2,"sections":[{"title":"江戸幕府","items":[{"question":"江戸幕府を開いたのは？","answer":"徳川家康","choices":["織田信長","豊臣秀吉","足利尊氏"],"missed":true},{"question":""}]},{"title":"空","items":[]}]}\n```');
    expect(r.subject).toBe('社会');
    expect(r.blank).toBe(2);
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0].title).toBe('江戸幕府');
    expect(r.sections[0].items).toEqual([{ question: '江戸幕府を開いたのは？', answer: '徳川家康', choices: ['織田信長', '豊臣秀吉', '足利尊氏'], missed: true }]);
  });
  it('空欄の印がついた問題は外して数える', () => {
    const r = parseExtracted('{"sections":[{"title":"A","items":[{"question":"q1","answer":"a1","blank":false},{"question":"q2","answer":"a2","blank":true}]},{"title":"B","items":[{"question":"q3","answer":"a3","blank":true}]}]}');
    expect(r.blank).toBe(2);
    expect(r.sections).toEqual([{ title: 'A', items: [{ question: 'q1', answer: 'a1' }] }]);
  });
  it('古い形（items だけ）も1つのまとまりとして読む', () => {
    const r = parseExtracted('{"items":[{"question":"a","answer":"b","missed":false}]}');
    expect(r.sections).toEqual([{ title: 'まとまり1', items: [{ question: 'a', answer: 'b' }] }]);
    expect(r.blank).toBe(0);
  });
  it('JSONでなければ空', () => {
    expect(parseExtracted('no json').sections).toEqual([]);
  });
});

describe('英単語・漢字は作らない・選択肢は7つまで', () => {
  it('kind が english_word / kanji の問題を外して数える', () => {
    const r = parseExtracted(JSON.stringify({ subject: '国語', sections: [{ title: 'A', items: [
      { question: '「けんこう」を漢字で', answer: '健康', kind: 'kanji' },
      { question: 'apple の意味', answer: 'りんご', kind: 'english_word' },
      { question: '枕草子の作者', answer: '清少納言', kind: 'normal', choices: ['紫式部', '和泉式部', '赤染衛門', '小野小町', '藤原道綱母', '菅原孝標女', '伊勢', '余分'] },
    ] }] }));
    expect(r.excluded).toBe(2);
    expect(r.sections[0].items).toHaveLength(1);
    expect(r.sections[0].items[0].choices).toHaveLength(7);
  });
});
