'use client';
import { useQuery } from '@tanstack/react-query';
import { api, Role } from './api';
import { useAuth } from '@/store/auth';

/**
 * The signed-in user's permissions, set per role on the Roles & Permissions
 * screen. The backend enforces them; the UI uses them to show menus and buttons.
 */
export function usePermissions() {
  const { token, user } = useAuth();
  const q = useQuery({
    queryKey: ['permissions', 'me', user?.id, user?.role],
    queryFn: () => api<{ role: Role; permissions: string[] }>('/permissions/me', { token }),
    enabled: !!token && !!user && !user.mustChangePassword,
    staleTime: 60_000,
  });
  const set = new Set(q.data?.permissions ?? []);
  return { ready: !!q.data, can: (key: string) => set.has(key), isPending: q.isPending };
}

export interface PermissionInfo {
  key: string;
  module: string;
  label: string;
  description: string | null;
  adminOnly: boolean;
  defaults: Role[];
}

export interface PermissionOverview {
  roles: Role[];
  permissions: PermissionInfo[];
  granted: Record<Role, string[]>;
}
