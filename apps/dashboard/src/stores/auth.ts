import { create } from 'zustand';
import { api, refreshSession, tokens } from '@/lib/api';
import type { Me } from '@/lib/types';

interface AuthState {
  me: Me | null;
  ready: boolean;
  boot: () => Promise<void>;
  login: (email: string, password: string, totp?: string) => Promise<void>;
  signup: (v: { companyName: string; name: string; email: string; phone: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const ME_KEY = 'ft-me';

export const useAuth = create<AuthState>((set) => ({
  me: null,
  ready: false,
  boot: async () => {
    const ok = await refreshSession();
    let me: Me | null = null;
    if (ok) {
      try {
        me = JSON.parse(sessionStorage.getItem(ME_KEY) ?? 'null') as Me | null;
      } catch {
        me = null;
      }
      if (!me) {
        const payload = JSON.parse(atob((tokens.get() ?? '..').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { sub: string; name: string; role: Me['role']; cid: string };
        me = { id: payload.sub, name: payload.name, role: payload.role, companyId: payload.cid, email: '' };
      }
    }
    set({ me, ready: true });
  },
  login: async (email, password, totp) => {
    const r = await api.post<{ accessToken: string; user: Me }>('/auth/admin/login', { email, password, ...(totp ? { totp } : {}) });
    tokens.set(r.accessToken);
    sessionStorage.setItem(ME_KEY, JSON.stringify(r.user));
    set({ me: r.user });
  },
  signup: async (v) => {
    const r = await api.post<{ accessToken: string; user: Me }>('/public/signup', v);
    tokens.set(r.accessToken);
    sessionStorage.setItem(ME_KEY, JSON.stringify(r.user));
    set({ me: r.user });
  },
  logout: async () => {
    await api.post('/auth/logout', {}).catch(() => undefined);
    tokens.set(null);
    sessionStorage.removeItem(ME_KEY);
    set({ me: null });
  },
}));

tokens.onLogout(() => {
  sessionStorage.removeItem(ME_KEY);
  useAuth.setState({ me: null });
});

export const isAdmin = (me: Me | null) => me?.role === 'ADMIN' || me?.role === 'SUPER_ADMIN';
