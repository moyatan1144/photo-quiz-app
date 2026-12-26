import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { assignClassroom, createClassroom, listClassrooms, renameClassroom, watchAllUsers } from '../lib/db';
import { todayJST } from '../lib/date';
import { roleOf, ROLE_LABEL } from '../lib/roles';
import { DEFAULT_SCORE } from '../shared/score.js';
import type { Classroom, UserDoc } from '../lib/types';
import TrialCodes from '../components/TrialCodes';

/** 管理者：教室の一覧・教室を作る・所属のない人を教室に入れる */
export default function OwnerHome() {
  const { config } = useAuth();
  const [rooms, setRooms] = useState<Classroom[] | null>(null);
  const [users, setUsers] = useState<UserDoc[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const today = todayJST();
  const threshold: number = (config as any).score?.threshold ?? DEFAULT_SCORE.threshold;
  const load = () => listClassrooms().then(setRooms).catch((e) => setMsg(e.message));
  useEffect(() => { load(); return watchAllUsers(setUsers); }, []);

  const stats = useMemo(() => {
    const m: Record<string, { students: number; undone: number; low: number; staff: number }> = {};
    for (const u of users) {
      const cid = u.classroomId || '';
      m[cid] ??= { students: 0, undone: 0, low: 0, staff: 0 };
      const r = roleOf(u);
      if (r === 'student') {
        m[cid].students++;
        if (u.summary?.nextDue && u.summary.nextDue <= today) m[cid].undone++;
        if (typeof u.score === 'number' && u.score < threshold) m[cid].low++;
      } else if (r === 'admin' || r === 'teacher') m[cid].staff++;
    }
    return m;
  }, [users, today, threshold]);
  // 以前から使っている生徒・講師で、まだ教室に入っていない人
  const unassigned = users.filter((u) => !u.classroomId && ['student', 'teacher', 'disabled'].includes(u.role));

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      await createClassroom(name);
      setName('');
      await load();
    } catch (err: any) {
      setMsg('作れませんでした: ' + err.message);
    } finally { setBusy(false); }
  }

  async function rename(c: Classroom) {
    const n = prompt('教室の名前', c.name);
    if (n && n.trim() && n !== c.name) { await renameClassroom(c.id, n.trim()); load(); }
  }

  return (
    <div className="stack">
      <h1>教室の一覧</h1>
      {msg && <p className="error">{msg}</p>}
      {rooms === null ? <p className="muted">読み込み中…</p> : rooms.length === 0 ? (
        <p className="notice">まだ教室がありません。下から教室を作ってください。</p>
      ) : (
        <ul className="list">
          {rooms.map((c) => {
            const s = stats[c.id] ?? { students: 0, undone: 0, low: 0, staff: 0 };
            return (
              <li key={c.id} className="card">
                <div className="row between">
                  <Link to={`/owner/c/${c.id}`} className="grow"><b>{c.name}</b></Link>
                  <button className="link small" onClick={() => rename(c)}>名前を変える</button>
                </div>
                <Link to={`/owner/c/${c.id}`} className="row between small">
                  <span>生徒 {s.students}人・教室/講師 {s.staff}人</span>
                  <span>
                    <span className={s.undone ? 'error' : 'ok'}>未実施 {s.undone}</span>・
                    <span className={s.low ? 'error' : 'ok'}>要注意 {s.low}</span> ›
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <form className="card stack" onSubmit={create}>
        <h2>教室を作る</h2>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 駅前教室" required />
        <button className="btn primary" disabled={busy}>{busy ? '作成中…' : '作る'}</button>
        <p className="small muted">作ると、教室用・講師用・生徒用のコードができます。教室を開いて「アカウント」タブで見られます。</p>
      </form>

      <TrialCodes users={users} />

      {unassigned.length > 0 && rooms && rooms.length > 0 && (
        <section className="card stack">
          <h2>まだ教室に入っていない人（{unassigned.length}人）</h2>
          <p className="small muted">前の仕組みで登録した生徒・講師です。教室を選ぶと、その教室で見られるようになります。</p>
          <ul className="list">
            {unassigned.map((u) => (
              <li key={u.uid} className="row between">
                <span><b>{u.displayName}</b> <span className="tag gray">{ROLE_LABEL[u.role]}</span></span>
                <select defaultValue="" onChange={(e) => e.target.value && assignClassroom(u.uid, e.target.value)}>
                  <option value="">教室を選ぶ</option>
                  {rooms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
