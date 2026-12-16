import { useEffect, useState } from 'react';
import { getClassCode, normalizeClassCode, setClassCode } from '../lib/db';

const randomCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 見間違えやすい 0/O・1/I は使わない
  const a = new Uint32Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => chars[n % chars.length]).join('');
};

/** 教室コード：新しく登録する生徒はこのコードを入れる（管理者だけが見られる） */
export default function ClassCodeCard() {
  const [code, setCode] = useState<string | null>(null);
  const [edit, setEdit] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { getClassCode().then((c) => { setCode(c); setEdit(c); }); }, []);

  async function save(next: string) {
    const c = normalizeClassCode(next);
    if (c.length < 4) return setMsg('4文字以上にしてください');
    if (code && !confirm(`教室コードを「${c}」に変えますか？\n前のコードでは新しく登録できなくなります（登録済みの生徒はそのまま使えます）。`)) return;
    await setClassCode(c);
    setCode(c); setEdit(c); setMsg('保存しました');
  }

  if (code === null) return <section className="card">読み込み中…</section>;
  return (
    <section className="card stack">
      <h2>教室コード</h2>
      {code ? <p className="big-num center">{code}</p> : <p className="notice">まだ教室コードがありません。作るまで、生徒は新しく登録できません。</p>}
      <p className="small muted">生徒ははじめてログインしたとき、このコードを入れると生徒として登録されます。コードを変えても、登録済みの生徒はそのまま使えます。</p>
      <div className="row">
        <input value={edit} onChange={(e) => setEdit(e.target.value)} autoCapitalize="characters" placeholder="4文字以上" />
        <button className="btn" onClick={() => save(edit)}>保存</button>
      </div>
      <button className="link small" onClick={() => save(randomCode())}>ランダムなコードを作る</button>
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}
