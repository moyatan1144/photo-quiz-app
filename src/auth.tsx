import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth } from './firebase';
import { ensureUser, loadConfig } from './lib/db';
import { AppConfig, DEFAULT_CONFIG } from './lib/config';
import type { UserDoc } from './lib/types';
import { levelOf } from './shared/levels.js';
import { listenForeground, refreshToken } from './lib/push';

interface Ctx {
  fbUser: User | null;
  user: UserDoc | null;
  config: AppConfig;
  loading: boolean;
  /** 管理者（変更できる） */
  isAdmin: boolean;
  /** 講師（管理画面を見るだけ） */
  readOnly: boolean;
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

  async function load(u: User) {
    const [doc, cfg] = await Promise.all([
      ensureUser(u.uid, u.email ?? '', u.displayName ?? ''),
      loadConfig(),
    ]);
    setUser(doc);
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
            refreshToken(u.uid);
            listenForeground();
          } catch (e) {
            console.error(e);
          }
        } else setUser(null);
        setLoading(false);
      }),
    [],
  );

  return (
    <AuthCtx.Provider
      value={{
        fbUser, user, config, loading,
        isAdmin: user?.role === 'admin',
        readOnly: user?.role === 'teacher',
        reload: async () => { if (fbUser) await load(fbUser); },
        logout: () => signOut(auth),
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}
