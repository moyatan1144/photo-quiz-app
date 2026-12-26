import { useEffect, useState } from 'react';
import {
  GoogleAuthProvider, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signInWithPopup, signInWithRedirect, getRedirectResult, sendPasswordResetEmail, updateProfile,
} from 'firebase/auth';
import { auth, ENTRY, type Entry } from '../firebase';
import { ENTRY_LABEL } from '../lib/roles';
import { isStandalone } from '../lib/pwa';
import { normalizeClassCode } from '../lib/db';
import { loadPendingJoin, looksLikeJoinCode, savePendingJoin } from '../lib/pendingJoin';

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
  trial: <p className="notice">🎟 <b>体験用のページ</b>（体験会コードで7日間使えます）</p>,
};

/**
 * 入口（生徒用・教室用・管理者用）ごとのログイン。どこもメールと Google が使える
 * はじめての人（生徒用・教室用）：① コードと名前 → ② Google かメールで登録 → ログインが終わると自動でそのコードで登録
 * 管理者用はコードが無いのでログインだけ
 */
export default function Login() {
  const canJoin = ENTRY !== 'owner';
  const pending = canJoin ? loadPendingJoin() : null;
  const [tab, setTab] = useState<'join' | 'login'>(pending ? 'join' : 'login');
  const [step, setStep] = useState<1 | 2>(pending ? 2 : 1);
  const [code, setCode] = useState(pending?.code ?? '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState(pending?.name ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const joining = canJoin && tab === 'join';

  // ホーム画面アプリの Google ログイン（リダイレクト）の結果。失敗しても以前は何も出なかった
  useEffect(() => {
    const tried = sessionStorage.getItem(REDIRECT_KEY);
    sessionStorage.removeItem(REDIRECT_KEY);
    getRedirectResult(auth)
      .then((r) => {
        if (!r && tried) setErr('Google でのログインが完了しませんでした。ホーム画面のアプリでは端末の設定で失敗することがあります。Safari（または Chrome）で開いてやり直すか、メールアドレスで登録してください。');
      })
      .catch((e: any) => setErr(`${MESSAGES[e.code] ?? 'Google でのログインに失敗しました'}（${e.code ?? e.message}）`));
  }, []);

  async function run(fn: () => Promise<unknown>) {
    setErr('');
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      setErr(e.code === 'auth/email-already-in-use' && joining
        ? 'このメールアドレスは登録済みです。上の「ログイン」からログインしてください（入れたコードはそのまま使われます）'
        : MESSAGES[e.code] ?? e.message);
    } finally {
      setBusy(false);
    }
  }

  const codeLabel = ENTRY === 'student' ? '生徒用コード' : ENTRY === 'trial' ? '体験会コード' : '教室用・講師用コード';

  // ① コードと名前
  const next = (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!looksLikeJoinCode(code)) return setErr(`${codeLabel}は英数字6文字です（例: AB12CD）。先生に確認してください`);
    if (!name.trim()) return setErr('名前を入れてください');
    savePendingJoin(code, name);
    setCode(normalizeClassCode(code));
    setStep(2);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (joining) {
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

  const switchTab = (t: 'join' | 'login') => { setTab(t); setErr(''); };

  return (
    <div className="page login">
      <img src="/icon.svg" width={72} height={72} alt="" />
      <h1>写真一問一答</h1>
      {HEAD[ENTRY]}

      {canJoin && (
        <div className="seg login-tabs">
          <button type="button" className={joining ? 'on' : ''} onClick={() => switchTab('join')}>はじめての人（登録）</button>
          <button type="button" className={!joining ? 'on' : ''} onClick={() => switchTab('login')}>ログイン</button>
        </div>
      )}

      {joining && step === 1 && (
        <form onSubmit={next} className="stack">
          <p className="small muted">① まず{ENTRY === 'student' ? '教室で聞いた' : ENTRY === 'trial' ? '体験会で受け取った' : '受け取った'}<b>{codeLabel}</b>と名前を入れます。コードはパスワードではありません。</p>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={`${codeLabel}（例: AB12CD）`}
            autoCapitalize="characters" autoComplete="off" required />
          <input placeholder={ENTRY === 'student' ? '名前（先生に表示されます）' : ENTRY === 'trial' ? '名前' : '名前（教室名や先生の名前）'} value={name} onChange={(e) => setName(e.target.value)} required />
          {err && <p className="error">{err}</p>}
          <button className="btn primary">次へ</button>
        </form>
      )}

      {joining && step === 2 && (
        <>
          <div className="card stack small join-summary">
            <span>{codeLabel}：<b>{code}</b>　名前：<b>{name}</b></span>
            <button type="button" className="link small" onClick={() => { setStep(1); setErr(''); }}>コード・名前を直す</button>
          </div>
          <p className="small muted">② Google のアカウントか、メールアドレスと<b>自分で決めたパスワード</b>で登録します。次からはこれでログインします。</p>
          <button className="btn google" onClick={google} disabled={busy}>Googleで登録</button>
          <div className="divider">または</div>
          <form onSubmit={submit} className="stack">
            <input type="email" placeholder="メールアドレス" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            <input type="password" placeholder="パスワード（6文字以上・自分で決める）" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
            {err && <p className="error">{err}</p>}
            <button className="btn primary" disabled={busy}>メールアドレスで登録</button>
          </form>
        </>
      )}

      {!joining && (
        <>
          {canJoin && <p className="small muted">登録したときと同じ方法（Google かメールアドレス）でログインしてください。</p>}
          <button className="btn google" onClick={google} disabled={busy}>Googleでログイン</button>
          <div className="divider">または</div>
          <form onSubmit={submit} className="stack">
            <input type="email" placeholder="メールアドレス" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            <input type="password" placeholder="パスワード" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            {err && <p className="error">{err}</p>}
            <button className="btn primary" disabled={busy}>ログイン</button>
          </form>
          {email && (
            <button className="link small" onClick={() => run(async () => { await sendPasswordResetEmail(auth, email); setErr('再設定メールを送りました'); })}>
              パスワードを忘れた
            </button>
          )}
        </>
      )}

      <div className="row center small entry-links">
        {ENTRY !== 'trial' && (['student', 'classroom', 'owner'] as Entry[]).filter((e) => e !== ENTRY).map((e) => (
          <a key={e} className="link small muted" href={ENTRY_LABEL[e].path}>{ENTRY_LABEL[e].title}へ</a>
        ))}
      </div>
    </div>
  );
}
