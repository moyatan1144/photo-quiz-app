import { Navigate, Route, Routes, NavLink, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { firebaseConfigured } from './firebase';
import Login from './pages/Login';
import Home from './pages/Home';
import Capture from './pages/Capture';
import Sets from './pages/Sets';
import TestSetup from './pages/TestSetup';
import Test from './pages/Test';
import Weak from './pages/Weak';
import Settings from './pages/Settings';
import Admin from './pages/Admin';
import AdminStudent from './pages/AdminStudent';
import InstallGuide from './components/InstallGuide';

function Shell() {
  const { user, fbUser, loading } = useAuth();
  const loc = useLocation();
  if (!firebaseConfigured)
    return (
      <div className="page">
        <h1>セットアップが必要です</h1>
        <p>.env に Firebase の設定を入れてください（README 参照）。</p>
      </div>
    );
  if (loading) return <div className="center muted">読み込み中…</div>;
  if (!fbUser) return <Login />;
  if (!user) return <div className="center muted">ユーザー情報を準備中…</div>;

  const inTest = loc.pathname.startsWith('/test/');
  const isAdmin = user.role === 'admin';
  return (
    <>
      {!inTest && <InstallGuide />}
      <main className={inTest ? 'test-root' : 'page'}>
        <Routes>
          <Route path="/" element={isAdmin ? <Navigate to="/admin" /> : <Home />} />
          <Route path="/capture" element={<Capture />} />
          <Route path="/sets" element={<Sets />} />
          <Route path="/weak" element={<Weak />} />
          <Route path="/setup/:type" element={<TestSetup />} />
          <Route path="/test/:type" element={<Test />} />
          <Route path="/test/:type/:setId" element={<Test />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/admin" element={isAdmin ? <Admin /> : <Navigate to="/" />} />
          <Route path="/admin/student/:uid" element={isAdmin ? <AdminStudent /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      {!inTest && (
        <nav className="tabbar">
          {isAdmin ? (
            <NavLink to="/admin">管理</NavLink>
          ) : (
            <>
              <NavLink to="/" end>ホーム</NavLink>
              <NavLink to="/capture">撮影</NavLink>
              <NavLink to="/sets">問題</NavLink>
              <NavLink to="/weak">苦手</NavLink>
            </>
          )}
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
