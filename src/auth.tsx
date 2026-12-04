import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth } from './firebase';
import { ensureUser, loadConfig } from './lib/db';
import { AppConfig, DEFAULT_CONFIG } from './lib/config';
import type { UserDoc } from './lib/types';
import { listenForeground, refreshToken } from './lib/push';

interface Ctx {
  fbUser: User | null;
  user: UserDoc | null;
  config: AppConfig;
  loading: boolean;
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
    setConfig(cfg);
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
        reload: async () => { if (fbUser) await load(fbUser); },
        logout: () => signOut(auth),
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}
