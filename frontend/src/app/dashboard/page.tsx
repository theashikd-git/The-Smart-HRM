'use client';
import { FormEvent, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { ROLE_INFO } from '@/lib/nav';

export default function Dashboard() {
  const { token, user } = useAuth();
  if (!token || !user) return null;
  const info = ROLE_INFO[user.role];

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
      <section className="rounded-lg border bg-white p-6">
        <h2 className="text-xl font-semibold">Welcome, {user.name}</h2>
        <p className="mt-1 text-slate-600">{info.blurb}</p>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Role</dt>
            <dd className="mt-0.5 font-medium">{info.label}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{user.employeeId ? 'Employee ID' : 'Email'}</dt>
            <dd className="mt-0.5 break-all font-medium">{user.employeeId ?? user.email}</dd>
          </div>
        </dl>
        <p className="mt-5 text-sm text-slate-500">Module screens appear in the menu as they are built.</p>
      </section>
      <ChangePassword token={token} />
    </div>
  );
}

function ChangePassword({ token }: { token: string }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      await api('/auth/change-password', { token, body: { currentPassword: current, newPassword: next } });
      setMsg({ ok: true, text: 'Password changed.' });
      setCurrent('');
      setNext('');
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Failed' });
    } finally {
      setBusy(false);
    }
  }

  const input = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';
  return (
    <section className="rounded-lg border bg-white p-6">
      <h2 className="text-lg font-semibold">Change password</h2>
      <form onSubmit={submit} className="mt-4 grid gap-4 text-sm">
        <label className="block font-medium">
          Current password
          <input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={input} />
        </label>
        <label className="block font-medium">
          New password (min 8 characters)
          <input type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={input} />
        </label>
        {msg && <p role="status" className={msg.ok ? 'text-brand-700' : 'text-red-700'}>{msg.text}</p>}
        <button disabled={busy} className="w-fit rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700 disabled:opacity-60">
          Update password
        </button>
      </form>
    </section>
  );
}
