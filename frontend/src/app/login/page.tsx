'use client';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError, AuthUser } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { Logo } from '@/components/Logo';

type Mode = 'employee' | 'admin';

export default function LoginPage() {
  const router = useRouter();
  const { ready, token, setSession } = useAuth();
  const [mode, setMode] = useState<Mode>('employee');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (ready && token) router.replace('/dashboard');
  }, [ready, token, router]);

  function switchMode(m: Mode) {
    setMode(m);
    setIdentifier('');
    setPassword('');
    setError('');
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = mode === 'employee' ? { employeeId: identifier, password } : { email: identifier, password };
      const res = await api<{ accessToken: string; user: AuthUser }>(`/auth/login/${mode}`, { body });
      setSession(res.accessToken, res.user);
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      {/* Left: logo section */}
      <section className="flex flex-col items-center justify-center bg-gradient-to-br from-brand-700 to-brand-900 p-10 text-white">
        <Logo size={72} light />
        <p className="mt-6 max-w-sm text-center text-lg text-brand-100">
          Employees, shifts, duty rosters, biometric attendance and leave, together in one place.
        </p>
      </section>

      {/* Right: form section */}
      <section className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold">Sign in</h1>
          <p className="mt-1 text-sm text-slate-500">Welcome back. Please log in to continue.</p>

          <div className="mt-6 grid grid-cols-2 rounded-lg bg-slate-200 p-1 text-sm font-medium" role="tablist">
            {([['employee', 'Employee Login'], ['admin', 'Administrator Login']] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => switchMode(m)}
                className={`rounded-md px-3 py-2 transition ${mode === m ? 'bg-white text-brand-700 shadow' : 'text-slate-600'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="identifier" className="block text-sm font-medium">
                {mode === 'employee' ? 'Employee ID' : 'Email'}
              </label>
              <input
                id="identifier"
                type={mode === 'admin' ? 'email' : 'text'}
                inputMode={mode === 'employee' ? 'numeric' : undefined}
                pattern={mode === 'employee' ? '[0-9]{1,9}' : undefined}
                title={mode === 'employee' ? 'Numbers only, e.g. 004' : undefined}
                autoComplete="username"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={mode === 'employee' ? 'e.g. 004' : 'name@hospital.com'}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <div>
              <label htmlFor="password" className="block text-sm font-medium">Password</label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
              />
            </div>
            {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
