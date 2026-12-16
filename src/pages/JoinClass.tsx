import { useState } from 'react';
import { useAuth } from '../auth';
import { joinClass } from '../lib/db';

/** はじめてログインした人：教室コードを入れて生徒として登録する */
export default function JoinClass() {
  const { fbUser, reload, logout } = useAuth();
  const [code, setCode] = useState('');
  const [name, setName] = useState(fbUser?.displayName ?? '');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!fbUser) return;
    if (!name.trim()) return setMsg('名前を入れてください');
    setBusy(true);
    setMsg('');
    try {
      await joinClass(fbUser.uid, fbUser.email ?? '', name, code);
      await reload();
    } catch (err: any) {
      setMsg(err?.code === 'permission-denied'
        ? '教室コードが違います。先生に確認してください。'
        : '登録できませんでした: ' + (err?.message ?? err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page stack">
      <h1>教室に参加する</h1>
      <p>はじめての方は、教室で聞いた<b>教室コード</b>を入れてください。コードが正しければ生徒として使えるようになります。</p>
      <p className="small muted">ログイン中：{fbUser?.email}</p>
      <form className="stack" onSubmit={submit}>
        <label>教室コード
          <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" placeholder="例: AB12CD" required />
        </label>
        <label>名前（先生に表示されます）
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 山田 太郎" required />
        </label>
        {msg && <p className="error">{msg}</p>}
        <button className="btn primary" disabled={busy}>{busy ? '確認中…' : '参加する'}</button>
      </form>
      <button className="link" onClick={logout}>別のアカウントでログインする</button>
    </div>
  );
}
