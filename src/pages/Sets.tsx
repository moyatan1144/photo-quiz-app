import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { deleteSet, listQuestions, listSets, retireSet } from '../lib/db';
import type { Question, QuizSet } from '../lib/types';
import { MODES, dailyFinalDay, isActive } from '../shared/modes.js';
import MemoryBadge from '../components/MemoryBadge';
import { todayJST } from '../lib/date';

function status(s: QuizSet, today: string, cycle?: object) {
  if (s.retired) return '覚えたので消した';
  if (s.graduated) return '覚えた（終了）';
  if (s.finalFailed) return '最終チェック終了（書き出し・苦手へ）';
  if (s.archived || (s.mode === 'pretest' && s.testDay && s.testDay < today)) return 'テスト終了';
  if ((s.activeCount ?? 1) <= 0) return '全問 苦手リストへ';
  if (s.mode === 'exam' && s.monthly) return `月1回の確認（8択） 次回 ${s.nextDue.slice(5).replace('-', '/')}`;
  if (s.mode === 'pretest' && s.testDay && s.cycleStart === s.testDay) return `当日で覚える ${(s.stage || 0) + 1}回目`;
  const fin = (s.mode || 'daily') !== 'pretest' ? dailyFinalDay(s, cycle) : s.mode === 'pretest' ? s.testDay ?? null : null;
  return `次回 ${s.nextDue.slice(5).replace('-', '/')}${fin ? (fin === s.nextDue ? '（最終チェック）' : `・最終 ${fin.slice(5).replace('-', '/')}`) : ''}`;
}

export default function Sets() {
  const { user, config } = useAuth();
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

  async function retire(s: QuizSet) {
    if (!confirm(`「${s.title}」は覚えたので、これからは出さないようにしますか？\n（記録は残ります）`)) return;
    await retireSet(user!.uid, s.id);
    load();
  }

  async function remove(s: QuizSet) {
    if (!confirm(`「${s.title}」を削除しますか？`)) return;
    await deleteSet(user!.uid, s.id);
    load();
  }

  const today = todayJST();
  const active = sets.filter((s) => isActive(s, today));
  const done = sets.filter((s) => !isActive(s, today));
  const row = (s: QuizSet) => (
        <div key={s.id} className={`card ${isActive(s, today) ? '' : 'faded'}`}>
          <button className="row between plain" onClick={() => toggle(s.id)}>
            <span><span className={`tag mode-${s.mode || 'daily'}`}>{MODES[s.mode || 'daily'].short}</span><span className="tag">{s.subject}</span> {s.title}
              {s.mode === 'pretest' && s.testDay && <span className="small muted">（テスト {s.testDay.slice(5).replace('-', '/')}）</span>}</span>
            <span className="muted small nowrap">{status(s, today, config.dailyCycle)}</span>
          </button>
          {open === s.id && (
            <div className="stack">
              {s.image && <img src={s.image} className="preview" alt="" />}
              <ol className="qlist">
                {qs.map((q) => (
                  <li key={q.id}>
                    {q.question}<br /><span className="answer">{q.answer}</span>
                    <div className="row between"><MemoryBadge q={q} /><span className="small muted">ミス{q.missCount}回</span></div>
                  </li>
                ))}
              </ol>
              <div className="row">
                {isActive(s, today) && <Link className="btn" to={`/test/review/${s.id}`}>今すぐ解く</Link>}
                {s.mode === 'exam' && isActive(s, today) && <button className="btn" onClick={() => retire(s)}>覚えたので消す</button>}
                <button className="btn danger" onClick={() => remove(s)}>削除</button>
              </div>
            </div>
          )}
        </div>
  );

  return (
    <div className="stack">
      <h1>登録した問題</h1>
      {active.map(row)}
      {done.length > 0 && <h2>終わった問題（{done.length}）</h2>}
      {done.map(row)}
      {sets.length === 0 && <p className="muted">まだありません。<Link to="/capture">撮影して追加</Link></p>}
    </div>
  );
}
