'use client';
import { FormEvent, useState } from 'react';
import { api, ApiError } from '@/lib/api';

/** Change-password form, folded away under the dashboard so it is always one click from any portal. */
export function ChangePassword({ token }: { token: string }) {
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
    <details className="group rounded-lg border bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold text-slate-800">
        Change password
        <span className="text-slate-400 transition group-open:rotate-180">▾</span>
      </summary>
      <form onSubmit={submit} className="grid gap-4 border-t px-4 py-4 text-sm sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="block font-medium">
          Current password
          <input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={input} />
        </label>
        <label className="block font-medium">
          New password (min 8 characters)
          <input type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={input} />
        </label>
        <button disabled={busy} className="h-10 w-fit rounded-md bg-brand-600 px-4 font-medium text-white hover:bg-brand-700 disabled:opacity-60">
          Update password
        </button>
        {msg && <p role="status" className={`sm:col-span-3 ${msg.ok ? 'text-brand-700' : 'text-red-700'}`}>{msg.text}</p>}
      </form>
    </details>
  );
}
