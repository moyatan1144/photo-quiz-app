import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { listQuestions, returnToDigital } from '../lib/db';
import type { Question } from '../lib/types';
import MemoryBadge from '../components/MemoryBadge';

export default function Weak() {
  const { user, config } = useAuth();
  const [qs, setQs] = useState<Question[] | null>(null);
  const load = () => user && listQuestions(user.uid, { weak: true }).then(setQs);
  useEffect(() => { load(); }, [user]);
  if (!qs) return <p className="muted">読み込み中…</p>;
  const superWeak = qs.filter((q) => q.superWeak);
  const weak = qs.filter((q) => !q.superWeak).sort((a, b) => b.missCount - a.missCount);

  async function back(q: Question) {
    if (!confirm('ノートで覚えた？ この問題をアプリの苦手リストに戻して確認します。')) return;
    await returnToDigital(user!.uid, q.id);
    load();
  }

  return (
    <div className="stack">
      <h1>苦手リスト</h1>

      <section className="card stack">
        <h2>✍️ 超苦手（ノートで覚える） {superWeak.length}問</h2>
        <p className="muted small">苦手リストに入ってからも{config.superWeakMiss}回まちがえた問題です。アプリでは覚えにくいので出題しません。<b>ノートに書いて覚えよう。</b>覚えたら「アプリで確認する」を押すと苦手リストに戻ります。</p>
        {superWeak.length === 0 ? <p className="small">ありません 👍</p> : (
          <ol className="qlist">
            {superWeak.map((q) => (
              <li key={q.id}><span className="tag">{q.subject}</span>{q.question}<br /><span className="answer">{q.answer}</span>
                <div className="row between"><MemoryBadge q={q} /><button className="link small" onClick={() => back(q)}>アプリで確認する</button></div></li>
            ))}
          </ol>
        )}
      </section>

      <section className="stack">
        <h2>苦手 {weak.length}問</h2>
        <p className="muted small">累計{config.weakThreshold}回まちがえた問題・最終チェックで間違えた問題が入ります。普段の復習・通知からは外れ、ここで練習します。3回つづけて正解したら外れます。</p>
        {weak.length === 0 ? <p>苦手な問題はまだありません 👍</p> : (
          <>
            <Link className="btn primary" to="/setup/weak">苦手問題を解く（{weak.length}問）</Link>
            <ol className="qlist">
              {weak.map((q) => (
                <li key={q.id}><span className="tag">{q.subject}</span>{q.question}<br /><span className="answer">{q.answer}</span>
                  <div className="row between"><MemoryBadge q={q} />
                    <span className="small muted">ミス{q.missCount}回・苦手に入ってから{q.weakMiss || 0}/{config.superWeakMiss}回</span></div></li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}
