import { useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { getClassroomCodes, regenerateCode, setRole, watchStaff } from '../lib/db';
import { ROLE_LABEL } from '../lib/roles';
import type { ClassroomCodes, UserDoc } from '../lib/types';

const CODE_INFO = {
  student: { label: '生徒用コード', note: '生徒は「生徒用のページ」でこのコードを入れて参加します', url: '/' },
  teacher: { label: '講師用コード', note: '講師（見るだけ）は「教室用のページ」でこのコードを入れて登録します', url: '/classroom' },
  admin: { label: '教室用コード', note: 'この教室を操作できるアカウントは「教室用のページ」でこのコードを入れて登録します', url: '/classroom' },
} as const;

/** 教室のコードと、教室・講師のアカウント */
export default function ClassroomMembers({ cid }: { cid: string }) {
  const { isOwner, user } = useAuth();
  const [codes, setCodes] = useState<ClassroomCodes | null>(null);
  const [staff, setStaff] = useState<UserDoc[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { getClassroomCodes(cid).then(setCodes).catch((e) => setMsg(e.message)); }, [cid]);
  useEffect(() => watchStaff(cid, setStaff), [cid]);

  async function renew(role: keyof typeof CODE_INFO) {
    if (!confirm(`${CODE_INFO[role].label}を作り直しますか？\n前のコードでは新しく登録できなくなります（登録済みの人はそのまま使えます）。`)) return;
    try {
      const next = await regenerateCode(cid, role);
      setCodes((c) => (c ? { ...c, [role]: next } : c));
    } catch (e: any) {
      setMsg('作り直せませんでした: ' + e.message);
    }
  }

  async function toggle(u: UserDoc) {
    const next = u.role === 'disabled' ? 'teacher' : 'disabled';
    if (!confirm(`${u.displayName} を${next === 'disabled' ? '停止' : '再開'}しますか？`)) return;
    await setRole(u.uid, next);
  }

  const order = ['student', 'teacher', 'admin'] as const;
  return (
    <div className="stack">
      <section className="card stack">
        <h2>コード</h2>
        {msg && <p className="error small">{msg}</p>}
        {!codes ? <p className="muted">読み込み中…</p> : order.map((role) => (
          <div key={role} className="code-row">
            <div className="row between">
              <b>{CODE_INFO[role].label}</b>
              {(role !== 'admin' || isOwner) && <button className="link small" onClick={() => renew(role)}>作り直す</button>}
            </div>
            <p className="code-big">{codes[role]}</p>
            <p className="small muted">{CODE_INFO[role].note}（{location.origin}{CODE_INFO[role].url}）</p>
          </div>
        ))}
      </section>

      <section className="card stack">
        <h2>教室・講師のアカウント（{staff.length}人）</h2>
        {staff.length === 0 && <p className="small muted">まだいません。上の教室用・講師用コードを渡して登録してもらいます。</p>}
        <ul className="list">
          {staff.map((u) => (
            <li key={u.uid} className="row between">
              <span><b>{u.displayName}</b> <span className="tag gray">{ROLE_LABEL[u.role]}</span><br /><span className="small muted">{u.email}</span></span>
              {(u.role === 'teacher' || u.role === 'disabled') && u.uid !== user?.uid && (
                <button className="btn small" onClick={() => toggle(u)}>{u.role === 'disabled' ? '再開' : '停止'}</button>
              )}
            </li>
          ))}
        </ul>
        <p className="small muted">講師は見るだけです。停止すると何も見られなくなります。</p>
      </section>
    </div>
  );
}
