import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, NavLink, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { firebaseConfigured, STAFF_ENTRY } from './firebase';
import Login from './pages/Login';
import Home from './pages/Home';
const Capture = lazy(() => import('./pages/Capture'));
const Sets = lazy(() => import('./pages/Sets'));
const TestSetup = lazy(() => import('./pages/TestSetup'));
const Test = lazy(() => import('./pages/Test'));
const Weak = lazy(() => import('./pages/Weak'));
const Settings = lazy(() => import('./pages/Settings'));
const Admin = lazy(() => import('./pages/Admin'));
const CalendarPage = lazy(() => import('./pages/CalendarPage'));
const AdminStudent = lazy(() => import('./pages/AdminStudent'));
import InstallGuide from './components/InstallGuide';
import JoinClass from './pages/JoinClass';

const ROLE_LABEL: Record<string, string> = { student: '生徒', admin: '管理者（教室）', teacher: '講師・閲覧のみ', disabled: '停止中' };

function Shell() {
  const { user, fbUser, loading, logout, needsJoin } = useAuth();
  const loc = useLocation();
  if (!firebaseConfigured)
    return (
      <div className="page">
        <h1>セットアップが必要です</h1>
        <p>.env に Firebase の設定を入れてください（README 参照）。</p>
      </div>
    );
  if (loading) return <div className="center muted">読み込み中…</div>;
  // /admin から始まるURLは教室（管理者・講師）用の入口。ログインも生徒用とは別
  const staffEntry = STAFF_ENTRY;
  if (!fbUser) return <Login staff={staffEntry} />;
  if (!user && needsJoin)
    return staffEntry ? (
      <div className="page stack">
        <h1>教室の管理ページ</h1>
        <p>このアカウントは管理者・講師として登録されていません。生徒の方は <a href="/">生徒用のページ</a> から教室コードを入れて参加してください。</p>
        <button className="btn" onClick={logout}>ログアウト</button>
      </div>
    ) : <JoinClass />;
  if (!user) return <div className="center muted">ユーザー情報を準備中…</div>;

  const inTest = loc.pathname.startsWith('/test/');
  if (user.role === 'disabled')
    return (
      <div className="page stack">
        <h1>このアカウントは停止中です</h1>
        <p>教室の管理者に連絡してください。</p>
        <button className="btn" onClick={logout}>ログアウト</button>
      </div>
    );
  // 管理者と講師（閲覧のみ）は管理画面
  const isAdmin = user.role === 'admin' || user.role === 'teacher';
  // 入口とアカウントの種類が合わないとき
  if (staffEntry !== isAdmin)
    return (
      <div className="page stack">
        <h1>{staffEntry ? '教室の管理ページ' : '写真一問一答'}</h1>
        <p>{staffEntry
          ? <>「{user.displayName}」は生徒のアカウントです。生徒の方は <a href="/">生徒用のページ</a> を使ってください。</>
          : <>「{user.displayName}」は先生（管理者・講師）のアカウントです。<a href="/admin">管理用のページ</a> を使ってください。</>}</p>
        <p className="small muted">このページでは別のアカウントでログインし直せます。</p>
        <button className="btn" onClick={logout}>ログアウトして別のアカウントで入る</button>
      </div>
    );
  return (
    <>
      {!inTest && <InstallGuide />}
      {!inTest && (
        <div className={`rolebar role-${user.role}`}>
          <span>{ROLE_LABEL[user.role] ?? user.role}</span>
          <span className="muted">{user.displayName}</span>
        </div>
      )}
      <main className={inTest ? 'test-root' : 'page'}>
        <Suspense fallback={<div className="center muted">読み込み中…</div>}>
        <Routes>
          <Route path="/" element={isAdmin ? <Navigate to="/admin" /> : <Home />} />
          <Route path="/capture" element={<Capture />} />
          <Route path="/sets" element={<Sets />} />
          <Route path="/weak" element={<Weak />} />
          <Route path="/setup/:type" element={<TestSetup />} />
          <Route path="/test/:type" element={<Test />} />
          <Route path="/test/:type/:setId" element={<Test />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/admin/student/:uid" element={<AdminStudent />} />
          <Route path="/admin/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to={isAdmin ? '/admin' : '/'} />} />
        </Routes>
        </Suspense>
      </main>
      {!inTest && (
        <nav className="tabbar">
          {isAdmin ? (
            <NavLink to="/admin" end>管理</NavLink>
          ) : (
            <>
              <NavLink to="/" end>ホーム</NavLink>
              <NavLink to="/capture">撮影</NavLink>
              <NavLink to="/sets">問題</NavLink>
              <NavLink to="/weak">苦手</NavLink>
            </>
          )}
          <NavLink to={isAdmin ? '/admin/settings' : '/settings'}>設定</NavLink>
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
