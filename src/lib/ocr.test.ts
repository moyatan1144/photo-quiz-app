import { describe, it, expect } from 'vitest';
import { parseCandidates } from './ocr';

describe('parseCandidates', () => {
  it('コードブロック付きでも読める', () => {
    const r = parseCandidates('```json\n{"subject":"社会","items":[{"question":"江戸幕府を開いたのは？","answer":"徳川家康"},{"question":""}]}\n```');
    expect(r.subject).toBe('社会');
    expect(r.items).toEqual([{ question: '江戸幕府を開いたのは？', answer: '徳川家康' }]);
  });
  it('間違えた問題の印を読む', () => {
    const r = parseCandidates('{"items":[{"question":"a","answer":"b","missed":true},{"question":"c","answer":"d","missed":false}]}');
    expect(r.items).toEqual([{ question: 'a', answer: 'b', missed: true }, { question: 'c', answer: 'd' }]);
  });
  it('壊れたJSONは空', () => {
    expect(parseCandidates('no json').items).toEqual([]);
  });
});
