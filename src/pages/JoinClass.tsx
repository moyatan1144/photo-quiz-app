import { useState } from 'react';
import { useAuth } from '../auth';
import { joinWithCode } from '../lib/db';
import { ENTRY } from '../firebase';
import { ENTRY_ROLES } from '../lib/roles';

const TEXT = {
  student: { title: '教室に参加する', lead: <>はじめての方は、教室で聞いた<b>生徒用コード</b>を入れてください。</>, ph: '例: AB12CD' },
  classroom: { title: '教室のアカウントを登録する', lead: <>管理者から受け取った<b>教室用コード</b>、または教室から受け取った<b>講師用コード</b>を入れてください。</>, ph: '例: KX7P2M' },
  owner: { title: '管理者用のページ', lead: null, ph: '' },
};

/** はじめてログインした人：コードを入れて登録する（生徒用は生徒、教室用は教室・講師） */
export default function JoinClass() {
  const { fbUser, reload, logout } = useAuth();
  const [code, setCode] = useState('');
  const [name, setName] = useState(fbUser?.displayName ?? '');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const t = TEXT[ENTRY];

  if (ENTRY === 'owner')
    return (
      <div className="page stack">
        <h1>{t.title}</h1>
        <p>「{fbUser?.email}」は管理者として登録されていません。</p>
        <p className="small muted">教室の方は <a href="/classroom">教室用のページ</a>、生徒の方は <a href="/">生徒用のページ</a> から入ってください。</p>
        <button className="btn" onClick={logout}>ログアウト</button>
      </div>
    );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!fbUser) return;
    if (!name.trim()) return setMsg('名前を入れてください');
    setBusy(true);
    setMsg('');
    try {
      await joinWithCode(fbUser.uid, fbUser.email ?? '', name, code, ENTRY_ROLES[ENTRY]);
      await reload();
    } catch (err: any) {
      setMsg(err?.message === 'code'
        ? ENTRY === 'student' ? 'コードが違います。先生に確認してください。' : 'コードが違います。教室用・講師用のコードか確認してください。'
        : err?.code === 'timeout'
          ? 'コードは正しいのですが、時間内に登録できませんでした。電波の良いところで、ページを読み込み直してからもう一度お試しください。'
          : `コードは正しいのですが、登録できませんでした（${err?.code ?? err?.message ?? err}）。ページを読み込み直してからもう一度お試しください。続くときはこの文を先生に伝えてください。`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page stack">
      <h1>{t.title}</h1>
      <p>{t.lead} コードが正しければ使えるようになります。</p>
      <p className="small muted">ログイン中：{fbUser?.email}</p>
      <form className="stack" onSubmit={submit}>
        <label>コード
          <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" placeholder={t.ph} required />
        </label>
        <label>{ENTRY === 'student' ? '名前（先生に表示されます）' : '名前（教室名や先生の名前）'}
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={ENTRY === 'student' ? '例: 山田 太郎' : '例: 駅前教室 / 佐藤先生'} required />
        </label>
        {msg && <p className="error">{msg}</p>}
        <button className="btn primary" disabled={busy}>{busy ? '確認中…' : '登録する'}</button>
      </form>
      <button className="link" onClick={logout}>別のアカウントでログインする</button>
    </div>
  );
}
