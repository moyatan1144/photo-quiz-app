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
};

export default function Login() {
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
      <p className="muted">撮るだけで問題に。忘れる前に復習。</p>

      <button className="btn google" onClick={google} disabled={busy}>Googleでログイン</button>
      <div className="divider">または</div>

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

      <button className="link" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
        {mode === 'login' ? 'はじめての人はこちら（メールで登録）' : 'すでに登録済みの人はこちら'}
      </button>
      {mode === 'login' && email && (
        <button className="link small" onClick={() => run(async () => { await sendPasswordResetEmail(auth, email); setErr('再設定メールを送りました'); })}>
          パスワードを忘れた
        </button>
      )}
    </div>
  );
}
