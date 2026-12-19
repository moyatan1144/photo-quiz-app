import { useState } from 'react';
import {
  GoogleAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signInWithPopup, signInWithRedirect, sendPasswordResetEmail, updateProfile,
} from 'firebase/auth';
import { auth } from '../firebase';
import { isStandalone } from '../lib/pwa';

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'メールアドレスかパスワードが違います',
  'auth/email-already-in-use': 'このメールアドレスは登録済みです。ログインしてください',
  'auth/weak-password': 'パスワードは6文字以上にしてください',
  'auth/invalid-email': 'メールアドレスの形式が正しくありません',
  'auth/operation-not-allowed': 'このログイン方法はまだ使えるようになっていません。先生に伝えてください（Firebase の Authentication でログイン方法を有効にする必要があります）',
  'auth/popup-closed-by-user': 'ログインの画面が閉じられました。もう一度お試しください',
  'auth/network-request-failed': '通信できませんでした。電波の良いところでもう一度お試しください',
  'auth/too-many-requests': '何度も失敗したので少し時間をおいてからお試しください',
};

/** staff=true は教室（管理者・講師）用の入口：登録・Googleログインは出さない */
export default function Login({ staff = false }: { staff?: boolean }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setErr('');
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      setErr(MESSAGES[e.code] ?? e.message);
    } finally {
      setBusy(false);
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === 'signup') {
        const c = await createUserWithEmailAndPassword(auth, email, password);
        if (name) await updateProfile(c.user, { displayName: name });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    });
  };

  const google = () =>
    run(async () => {
      const p = new GoogleAuthProvider();
      // ホーム画面アプリではポップアップが開けない端末があるためリダイレクト
      if (isStandalone()) await signInWithRedirect(auth, p);
      else await signInWithPopup(auth, p);
    });

  return (
    <div className="page login">
      <img src="/icon.svg" width={72} height={72} alt="" />
      <h1>写真一問一答</h1>
      {staff ? (
        <p className="notice">🏫 <b>教室の管理ページ</b>（管理者・講師用）</p>
      ) : (
        <p className="muted">撮るだけで問題に。忘れる前に復習。</p>
      )}

      {!staff && (
        <>
          <button className="btn google" onClick={google} disabled={busy}>Googleでログイン</button>
          <div className="divider">または</div>
        </>
      )}

      <form onSubmit={submit} className="stack">
        {mode === 'signup' && (
          <input placeholder="名前（先生に表示されます）" value={name} onChange={(e) => setName(e.target.value)} required />
        )}
        <input type="email" placeholder="メールアドレス" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        <input type="password" placeholder="パスワード（6文字以上）" value={password} onChange={(e) => setPassword(e.target.value)} required
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
        {err && <p className="error">{err}</p>}
        <button className="btn primary" disabled={busy}>{mode === 'signup' ? '登録する' : 'ログイン'}</button>
      </form>

      {!staff && (
        <button className="link" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? 'はじめての人はこちら（メールで登録）' : 'すでに登録済みの人はこちら'}
        </button>
      )}
      {mode === 'login' && email && (
        <button className="link small" onClick={() => run(async () => { await sendPasswordResetEmail(auth, email); setErr('再設定メールを送りました'); })}>
          パスワードを忘れた
        </button>
      )}
      {staff ? <a className="link small" href="/">生徒の方はこちら</a> : <a className="link small muted" href="/admin">教室の先生はこちら</a>}
    </div>
  );
}
