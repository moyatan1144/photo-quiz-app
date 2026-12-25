import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth } from './firebase';
import { ensureUser, getClassroom, loadConfig } from './lib/db';
import { roleOf } from './lib/roles';
import { AppConfig, DEFAULT_CONFIG } from './lib/config';
import type { UserDoc } from './lib/types';
import { levelOf } from './shared/levels.js';
import { listenForeground, refreshToken } from './lib/push';
import { clearPendingJoin } from './lib/pendingJoin';

interface Ctx {
  fbUser: User | null;
  user: UserDoc | null;
  config: AppConfig;
  loading: boolean;
  /** ログインしたがまだ生徒登録していない（教室コードの入力が必要） */
  needsJoin: boolean;
  /** ログイン後のユーザー情報の読み込みに失敗した（エラーの内容） */
  loadError: string;
  /** 実際の立場（以前の教室アカウントは owner） */
  role: string | null;
  /** 管理者（全部の教室） */
  isOwner: boolean;
  /** 生徒のデータを操作できる（管理者・教室） */
  isAdmin: boolean;
  /** 講師（見るだけ） */
  readOnly: boolean;
  /** 所属している教室の名前 */
  classroomName: string;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthCtx = createContext<Ctx>(null as any);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [user, setUser] = useState<UserDoc | null>(null);
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [needsJoin, setNeedsJoin] = useState(false);
  const [classroomName, setClassroomName] = useState('');
  const [loadError, setLoadError] = useState('');

  async function load(u: User) {
    setLoadError('');
    const [doc, cfg] = await Promise.all([ensureUser(u.uid), loadConfig()]);
    setUser(doc);
    setNeedsJoin(!doc);
    if (!doc) return;
    clearPendingJoin(); // すでに登録済みの人が「はじめての人」から入ったとき
    if (doc.classroomId) getClassroom(doc.classroomId).then((c) => setClassroomName(c?.name ?? '')).catch(() => {});
    else setClassroomName('');
    // 生徒の暗記強度に合わせて間隔・合格ラインを差し替える
    const lv = levelOf((cfg as any).levels, doc.intensity?.level ?? 3);
    setConfig({ ...cfg, intervals: lv.intervals, passRate: lv.passRate });
  }

  useEffect(
    () =>
      onAuthStateChanged(auth, async (u) => {
        setFbUser(u);
        if (u) {
          try {
            await load(u);
            refreshToken(u.uid).catch(() => {});
            listenForeground();
          } catch (e: any) {
            console.error(e);
            setLoadError(e?.code ?? e?.message ?? String(e));
          }
        } else { setUser(null); setNeedsJoin(false); }
        setLoading(false);
      }),
    [],
  );

  return (
    <AuthCtx.Provider
      value={{
        fbUser, user, config, loading, needsJoin, loadError,
        role: roleOf(user),
        isOwner: roleOf(user) === 'owner',
        isAdmin: roleOf(user) === 'owner' || roleOf(user) === 'admin',
        readOnly: roleOf(user) === 'teacher',
        classroomName,
        reload: async () => { if (fbUser) await load(fbUser).catch((e: any) => setLoadError(e?.code ?? e?.message ?? String(e))); },
        logout: () => signOut(auth),
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}
