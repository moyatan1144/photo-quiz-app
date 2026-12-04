import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { deleteSet, listQuestions, listSets } from '../lib/db';
import type { Question, QuizSet } from '../lib/types';

export default function Sets() {
  const { user } = useAuth();
  const [sets, setSets] = useState<QuizSet[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [qs, setQs] = useState<Question[]>([]);
  const load = () => user && listSets(user.uid).then((s) => setSets(s.sort((a, b) => b.createdAt - a.createdAt)));
  useEffect(() => { load(); }, [user]);

  async function toggle(id: string) {
    if (open === id) return setOpen(null);
    setOpen(id);
    setQs(await listQuestions(user!.uid, { setId: id }));
  }

  async function remove(s: QuizSet) {
    if (!confirm(`「${s.title}」を削除しますか？`)) return;
    await deleteSet(user!.uid, s.id);
    load();
  }

  return (
    <div className="stack">
      <h1>登録した問題</h1>
      {sets.length === 0 && <p className="muted">まだありません。<Link to="/capture">撮影して追加</Link></p>}
      {sets.map((s) => (
        <div key={s.id} className="card">
          <button className="row between plain" onClick={() => toggle(s.id)}>
            <span><span className="tag">{s.subject}</span> {s.title}</span>
            <span className="muted small">{(s.activeCount ?? 1) > 0 ? `次回 ${s.nextDue.slice(5).replace('-', '/')}` : '全問 苦手リストへ'}</span>
          </button>
          {open === s.id && (
            <div className="stack">
              {s.image && <img src={s.image} className="preview" alt="" />}
              <ol className="qlist">
                {qs.map((q) => (
                  <li key={q.id}>
                    {q.question}<br /><span className="answer">{q.answer}</span>
                    <span className="small muted"> ミス{q.missCount}回{q.weak ? '・苦手' : ''}</span>
                  </li>
                ))}
              </ol>
              <div className="row">
                {(s.activeCount ?? 1) > 0 && <Link className="btn" to={`/test/review/${s.id}`}>今すぐ解く</Link>}
                <button className="btn danger" onClick={() => remove(s)}>削除</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
