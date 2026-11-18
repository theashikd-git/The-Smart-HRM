import { create } from 'zustand';
import { AuthUser } from '@/lib/api';

const KEY = 'hrm_auth';

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  ready: boolean;
  hydrate: () => void;
  setSession: (token: string, user: AuthUser) => void;
  logout: () => void;
}

export const useAuth = create<AuthState>((set) => ({
  token: null,
  user: null,
  ready: false,
  hydrate: () => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const { token, user } = JSON.parse(raw);
        set({ token, user, ready: true });
        return;
      }
    } catch {}
    set({ ready: true });
  },
  setSession: (token, user) => {
    try { localStorage.setItem(KEY, JSON.stringify({ token, user })); } catch {}
    set({ token, user });
  },
  logout: () => {
    try { localStorage.removeItem(KEY); } catch {}
    set({ token: null, user: null });
  },
}));
