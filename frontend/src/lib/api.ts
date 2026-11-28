export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

export type Role = 'EMPLOYEE' | 'SUPERVISOR' | 'MANAGER' | 'HR' | 'ADMIN' | 'DIRECTOR';

export interface AuthUser {
  id: number;
  name: string;
  role: Role;
  employeeId: string | null;
  email: string | null;
  /** Set for new Employee ID logins until they replace the temporary password. */
  mustChangePassword?: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Please try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // an expired or revoked session: let the app sign out
    if (res.status === 401 && opts.token && typeof window !== 'undefined') window.dispatchEvent(new Event('hrm:unauthorized'));
    const m = Array.isArray(data.message) ? data.message.join(', ') : data.message;
    throw new ApiError(res.status, m ?? 'Something went wrong');
  }
  return data as T;
}
