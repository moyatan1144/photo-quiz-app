import { useEffect, useState } from 'react';
import {
  GoogleAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signInWithPopup, signInWithRedirect, getRedirectResult, sendPasswordResetEmail, updateProfile,
} from 'firebase/auth';
import { auth, ENTRY, type Entry } from '../firebase';
import { ENTRY_LABEL } from '../lib/roles';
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
  'auth/unauthorized-domain': 'このページからは Google でログインできない設定になっています。先生に伝えてください（unauthorized-domain）',
  'auth/popup-blocked': 'ログインの画面（ポップアップ）が開けませんでした。ブラウザのポップアップを許可するか、メールで登録してください',
  'auth/web-storage-unsupported': 'このブラウザの設定では Google でログインできません。Safari か Chrome で開くか、メールで登録してください',
};
/** Google でログインして戻ってきたのにログインできていないとき（ホーム画面アプリで起きやすい） */
const REDIRECT_KEY = 'pqa-google-redirect';

const HEAD: Record<Entry, React.ReactNode> = {
  student: <p className="muted">撮るだけで問題に。忘れる前に復習。</p>,
  classroom: <p className="notice">🏫 <b>教室用のページ</b>（教室・講師）</p>,
  owner: <p className="notice owner">🔑 <b>管理者用のページ</b>（教室の管理）</p>,
};

/** 入口（生徒用・教室用・管理者用）ごとのログイン。どこもメールと Google が使える */
export default function Login() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // ホーム画面アプリの Google ログイン（リダイレクト）の結果。失敗しても以前は何も出なかった
  useEffect(() => {
    const tried = sessionStorage.getItem(REDIRECT_KEY);
    sessionStorage.removeItem(REDIRECT_KEY);
    getRedirectResult(auth)
      .then((r) => {
        if (!r && tried) setErr('Google でのログインが完了しませんでした。ホーム画面のアプリでは端末の設定で失敗することがあります。Safari（または Chrome）で開いてログインするか、「はじめての人はこちら（メールで登録）」をお使いください。');
      })
      .catch((e: any) => setErr(`${MESSAGES[e.code] ?? 'Google でのログインに失敗しました'}（${e.code ?? e.message}）`));
  }, []);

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
      if (isStandalone()) { sessionStorage.setItem(REDIRECT_KEY, '1'); await signInWithRedirect(auth, p); }
      else await signInWithPopup(auth, p);
    });

  return (
    <div className="page login">
      <img src="/icon.svg" width={72} height={72} alt="" />
      <h1>写真一問一答</h1>
      {HEAD[ENTRY]}
      {ENTRY !== 'owner' && (
        <p className="small muted">
          はじめての人：Google でログインするか、「はじめての人はこちら」から<b>自分で決めたパスワード</b>で登録 →
          次の画面で{ENTRY === 'student' ? '生徒用コード' : '教室用（講師用）コード'}を入れます。コードはパスワードではありません。
        </p>
      )}

      <button className="btn google" onClick={google} disabled={busy}>Googleでログイン</button>
      <div className="divider">または</div>

      <form onSubmit={submit} className="stack">
        {mode === 'signup' && (
          <input placeholder={ENTRY === 'student' ? '名前（先生に表示されます）' : '名前'} value={name} onChange={(e) => setName(e.target.value)} required />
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
      <div className="row center small entry-links">
        {(['student', 'classroom', 'owner'] as Entry[]).filter((e) => e !== ENTRY).map((e) => (
          <a key={e} className="link small muted" href={ENTRY_LABEL[e].path}>{ENTRY_LABEL[e].title}へ</a>
        ))}
      </div>
    </div>
  );
}
