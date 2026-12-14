import { useEffect, useState } from 'react';
import { createAccountAsAdmin } from '../firebase';
import { createTeacherDoc, setRole, watchStaff } from '../lib/db';
import type { UserDoc } from '../lib/types';

const MSG: Record<string, string> = {
  'auth/email-already-in-use': 'このメールアドレスはすでに登録されています',
  'auth/weak-password': 'パスワードは6文字以上にしてください',
  'auth/invalid-email': 'メールアドレスの形式が正しくありません',
};

/** 講師アカウントの作成・停止（管理者だけ） */
export default function TeacherManager() {
  const [staff, setStaff] = useState<UserDoc[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => watchStaff(setStaff), []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      const uid = await createAccountAsAdmin(email.trim(), pw, name.trim());
      await createTeacherDoc(uid, email.trim(), name.trim());
      setMsg(`講師「${name}」を作りました。メールアドレスとパスワードを本人に伝えてください（ログイン後、本人がパスワードを変える場合は「パスワードを忘れた」から）。`);
      setName(''); setEmail(''); setPw('');
    } catch (err: any) {
      setMsg(MSG[err.code] ?? `作成できませんでした：${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <p className="small muted">講師は生徒の一覧・詳細・カレンダー・習慣データを<b>見るだけ</b>できます。通知の送信・暗記強度・予定・モードの変更はできません。</p>
      <ul className="list">
        {staff.map((t) => (
          <li key={t.uid} className="row between">
            <span><b>{t.displayName}</b> {t.role === 'disabled' && <span className="tag gray">停止中</span>}<br /><span className="small muted">{t.email}</span></span>
            {t.role === 'teacher'
              ? <button className="link small" onClick={() => confirm(`${t.displayName} を停止しますか？（ログインしても見られなくなります）`) && setRole(t.uid, 'disabled')}>停止</button>
              : <button className="link small" onClick={() => setRole(t.uid, 'teacher')}>再開</button>}
          </li>
        ))}
        {staff.length === 0 && <li className="muted small">講師はまだいません</li>}
      </ul>
      <form className="card stack" onSubmit={create}>
        <h2>講師アカウントを作る</h2>
        <label>名前<input value={name} onChange={(e) => setName(e.target.value)} required placeholder="例：田中先生" /></label>
        <label>メールアドレス<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" /></label>
        <label>最初のパスワード（6文字以上）<input type="text" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} autoComplete="off" /></label>
        <button className="btn primary" disabled={busy}>{busy ? '作成中…' : '作成（閲覧のみ）'}</button>
        {msg && <p className="small">{msg}</p>}
      </form>
    </div>
  );
}
