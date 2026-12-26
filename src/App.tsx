import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, NavLink, useLocation, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { ENTRY, firebaseConfigured } from './firebase';
import { ENTRY_LABEL, ENTRY_ROLES, ROLE_LABEL, entryOfRole } from './lib/roles';
import Login from './pages/Login';
import Home from './pages/Home';
import Today from './pages/Today';
const Capture = lazy(() => import('./pages/Capture'));
const Sets = lazy(() => import('./pages/Sets'));
const TestSetup = lazy(() => import('./pages/TestSetup'));
const Test = lazy(() => import('./pages/Test'));
const Weak = lazy(() => import('./pages/Weak'));
const Settings = lazy(() => import('./pages/Settings'));
const Admin = lazy(() => import('./pages/Admin'));
const CalendarPage = lazy(() => import('./pages/CalendarPage'));
const AdminStudent = lazy(() => import('./pages/AdminStudent'));
const OwnerHome = lazy(() => import('./pages/OwnerHome'));
import InstallGuide from './components/InstallGuide';
import NotifyPrompt from './components/NotifyPrompt';
import { trialDaysLeft } from './shared/modes.js';
import JoinClass from './pages/JoinClass';

/** 管理者が1つの教室を開いたとき */
function OwnerClassroom() {
  const { cid = '' } = useParams();
  return <Admin cid={cid} base={`/owner/c/${cid}`} />;
}
function OwnerStudent() {
  const { cid = '' } = useParams();
  return <AdminStudent base={`/owner/c/${cid}`} />;
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  const { logout } = useAuth();
  return (
    <div className="page stack">
      <h1>{title}</h1>
      {children}
      <button className="btn" onClick={logout}>ログアウトして別のアカウントで入る</button>
    </div>
  );
}

function Shell() {
  const { user, fbUser, loading, needsJoin, role, classroomName, loadError, reload } = useAuth();
  const loc = useLocation();
  if (!firebaseConfigured)
    return (
      <div className="page">
        <h1>セットアップが必要です</h1>
        <p>.env に Firebase の設定を入れてください（README 参照）。</p>
      </div>
    );
  if (loading) return <div className="center muted">読み込み中…</div>;
  // 入口（/ 生徒、/classroom 教室・講師、/owner 管理者）ごとにログインも別
  if (!fbUser) return <Login />;
  if (!user && needsJoin) return <JoinClass />;
  if (!user && loadError)
    return (
      <Message title="ユーザー情報を読み込めませんでした">
        <p>電波の良いところで「もう一度読み込む」を押してください。続くときは、下の文を先生に伝えてください。</p>
        <p className="small muted">ログイン中：{fbUser.email ?? '(メールなし)'}／{loadError}</p>
        <button className="btn primary" onClick={() => reload()}>もう一度読み込む</button>
      </Message>
    );
  if (!user || !role) return <div className="center muted">ユーザー情報を準備中…</div>;

  if (role === 'disabled')
    return <Message title="このアカウントは停止中です"><p>教室の管理者に連絡してください。</p></Message>;
  // 入口とアカウントが合わないとき
  if (!ENTRY_ROLES[ENTRY].includes(role)) {
    const right = entryOfRole(role);
    return (
      <Message title={ENTRY_LABEL[ENTRY].title}>
        <p>「{user.displayName}」は<b>{ROLE_LABEL[role]}</b>のアカウントです。
          {right && <> <a href={ENTRY_LABEL[right].path}>{ENTRY_LABEL[right].title}</a> を使ってください。</>}</p>
        <p className="small muted">このページでは別のアカウントでログインし直せます。</p>
      </Message>
    );
  }
  // 体験：7日間が過ぎたら使えない
  const daysLeft = trialDaysLeft(user);
  if (daysLeft === 0)
    return (
      <Message title="体験期間が終わりました">
        <p>7日間の体験は終わりました。ご利用ありがとうございました。</p>
        <p>続けて使いたいときは、教室の先生に相談してください。</p>
      </Message>
    );
  if (ENTRY === 'classroom' && !user.classroomId)
    return <Message title="教室用のページ"><p>このアカウントはまだどの教室にも入っていません。管理者に連絡してください。</p></Message>;

  const inTest = loc.pathname.startsWith('/test/');
  const bar = !inTest && (
    <div className={`rolebar role-${role}`}>
      <span>{ROLE_LABEL[role] ?? role}{classroomName && `・${classroomName}`}{daysLeft !== null && `・あと${daysLeft}日`}</span>
      <span className="muted">{user.displayName}</span>
    </div>
  );

  if (ENTRY === 'owner')
    return (
      <>
        <InstallGuide />
        <NotifyPrompt />
        {bar}
        <main className="page">
          <Suspense fallback={<div className="center muted">読み込み中…</div>}>
            <Routes>
              <Route path="/owner" element={<OwnerHome />} />
              <Route path="/owner/c/:cid" element={<OwnerClassroom />} />
              <Route path="/owner/c/:cid/student/:uid" element={<OwnerStudent />} />
              <Route path="/owner/settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/owner" />} />
            </Routes>
          </Suspense>
        </main>
        <nav className="tabbar">
          <NavLink to="/owner">教室一覧</NavLink>
          <NavLink to="/owner/settings">設定</NavLink>
        </nav>
      </>
    );

  if (ENTRY === 'classroom') {
    const cid = user.classroomId!;
    return (
      <>
        <InstallGuide />
        <NotifyPrompt />
        {bar}
        <main className="page">
          <Suspense fallback={<div className="center muted">読み込み中…</div>}>
            <Routes>
              <Route path="/classroom" element={<Admin cid={cid} base="/classroom" />} />
              <Route path="/classroom/student/:uid" element={<AdminStudent base="/classroom" />} />
              <Route path="/classroom/settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/classroom" />} />
            </Routes>
          </Suspense>
        </main>
        <nav className="tabbar">
          <NavLink to="/classroom" end>教室</NavLink>
          <NavLink to="/classroom/settings">設定</NavLink>
        </nav>
      </>
    );
  }

  return (
    <>
      {!inTest && <InstallGuide />}
      {!inTest && <NotifyPrompt />}
      {bar}
      <main className={inTest ? 'test-root' : 'page'}>
        <Suspense fallback={<div className="center muted">読み込み中…</div>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/today" element={<Today />} />
          <Route path="/capture" element={<Capture />} />
          <Route path="/sets" element={<Sets />} />
          <Route path="/weak" element={<Weak />} />
          <Route path="/setup/:type" element={<TestSetup />} />
          <Route path="/test/:type" element={<Test />} />
          <Route path="/test/:type/:setId" element={<Test />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        </Suspense>
      </main>
      {!inTest && (
        <nav className="tabbar">
          <NavLink to="/" end>ホーム</NavLink>
          <NavLink to="/today">やること</NavLink>
          <NavLink to="/capture">撮影</NavLink>
          <NavLink to="/sets">問題</NavLink>
          <NavLink to="/weak">苦手</NavLink>
          <NavLink to="/settings">設定</NavLink>
        </nav>
      )}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
