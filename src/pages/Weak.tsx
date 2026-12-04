import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { listQuestions } from '../lib/db';
import type { Question } from '../lib/types';

export default function Weak() {
  const { user, config } = useAuth();
  const [qs, setQs] = useState<Question[] | null>(null);
  useEffect(() => { user && listQuestions(user.uid, { weak: true }).then(setQs); }, [user]);
  if (!qs) return <p className="muted">読み込み中…</p>;
  return (
    <div className="stack">
      <h1>苦手リスト</h1>
      <p className="muted small">累計{config.weakThreshold}回まちがえた問題が入ります。ここに入った問題は普段の復習・通知からは外れ、ここで練習します。</p>
      {qs.length === 0 ? <p>苦手な問題はまだありません 👍</p> : (
        <>
          <Link className="btn primary" to="/setup/weak">苦手問題を解く（{qs.length}問）</Link>
          <ol className="qlist">
            {qs.sort((a, b) => b.missCount - a.missCount).map((q) => (
              <li key={q.id}><span className="tag">{q.subject}</span>{q.question}<br /><span className="answer">{q.answer}</span>
                <span className="small muted"> ミス{q.missCount}回</span></li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
