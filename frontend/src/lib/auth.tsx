import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, getToken, setToken } from './api';

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: string;
  roleName: string;
  employeeId: number | null;
  designation: string | null;
  empCode: string | null;
}

interface Session {
  user: SessionUser;
  permissions: Record<string, string>;
}

interface AuthValue {
  session: Session | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));

  useEffect(() => {
    const bootToken = getToken();
    if (!bootToken) return;
    api<Session>('/auth/me')
      .then((s) => { if (getToken() === bootToken) setSession(s); })
      .catch((e) => { if (e instanceof ApiError && e.status === 401 && getToken() === bootToken) setToken(null); })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const expired = () => {
      setSession(null);
      queryClient.clear();
    };
    window.addEventListener('auth:expired', expired);
    return () => window.removeEventListener('auth:expired', expired);
  }, [queryClient]);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await api<Session & { token: string }>('/auth/login', { method: 'POST', body: { email, password } });
      queryClient.clear();
      setToken(result.token);
      setSession({ user: result.user, permissions: result.permissions });
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try { sessionStorage.setItem('crm-no-autologin', '1'); } catch { /* ignore */ }
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    setSession(null);
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo(() => ({ session, loading, login, logout }), [session, loading, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

/** For pages behind the login wall. `can` mirrors the server permission matrix. */
export function useSession() {
  const { session } = useAuth();
  if (!session) throw new Error('No session');
  const can = (module: string, action: 'r' | 'c' | 'u' | 'd' | 'a' = 'r') => Boolean(session.permissions[module]?.includes(action));
  return { user: session.user, can };
}
