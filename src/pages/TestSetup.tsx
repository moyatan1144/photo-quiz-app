import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { listQuestions } from '../lib/db';
import type { Question } from '../lib/types';

/** まとめテスト・苦手テストのモード選択（問題数・科目・タイムアタック） */
export default function TestSetup() {
  const { type } = useParams<{ type: 'weekly' | 'weak' }>();
  const { user, config } = useAuth();
  const nav = useNavigate();
  const [qs, setQs] = useState<Question[] | null>(null);
  const [subject, setSubject] = useState('all');
  const [count, setCount] = useState<number>(10);
  const [ta, setTa] = useState(false);

  useEffect(() => {
    if (!user) return;
    listQuestions(user.uid).then((all) =>
      setQs(all.filter((q) => (type === 'weak' ? q.weak : q.missCount >= config.weeklyMinMiss))));
  }, [user, type, config]);

  if (!qs) return <p className="muted">読み込み中…</p>;
  const subjects = [...new Set(qs.map((q) => q.subject))];
  const pool = qs.filter((q) => subject === 'all' || q.subject === subject).length;
  const title = type === 'weak' ? '苦手テスト' : 'まとめテスト';

  return (
    <div className="stack">
      <h1>{title}</h1>
      <p className="muted small">
        {type === 'weak' ? '苦手リストの問題から出題します。' : `累計${config.weeklyMinMiss}回以上まちがえた問題から出題します。`}
      </p>
      {qs.length === 0 ? <p>対象の問題がありません。</p> : (
        <>
          <label>科目
            <select value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="all">すべて（{qs.length}問）</option>
              {subjects.map((s) => <option key={s} value={s}>{s}（{qs.filter((q) => q.subject === s).length}問）</option>)}
            </select>
          </label>
          <fieldset className="seg">
            <legend>問題数</legend>
            {[10, 20, 30, 0].map((n) => (
              <button key={n} className={count === n ? 'on' : ''} onClick={() => setCount(n)}>{n === 0 ? '全部' : `${n}問`}</button>
            ))}
          </fieldset>
          <label className="row"><input type="checkbox" checked={ta} onChange={(e) => setTa(e.target.checked)} />
            タイムアタック（1問{config.timeAttackSecPerQuestion}秒 × 問題数）</label>
          <button className="btn primary" onClick={() => nav(`/test/${type}?subject=${encodeURIComponent(subject)}&count=${count}&ta=${ta ? 1 : 0}`)}>
            開始（{count === 0 ? pool : Math.min(count, pool)}問）
          </button>
        </>
      )}
    </div>
  );
}
