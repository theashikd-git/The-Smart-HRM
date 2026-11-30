'use client';
import { FormEvent, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { btnPrimary, inputCls, NoticeBar } from './ui';

/** First sign-in with a temporary password: the user must set their own before anything else. */
export function ForcePasswordChange() {
  const { token, user, setSession } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (next !== again) return setError('The two new passwords do not match.');
    if (user?.employeeId && next.trim() === user.employeeId) return setError('Your new password must not be your Employee ID.');
    setBusy(true);
    try {
      await api('/auth/change-password', { token, body: { currentPassword: current, newPassword: next } });
      setSession(token!, { ...user!, mustChangePassword: false });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the password');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-md rounded-lg border bg-white p-6">
      <h2 className="text-lg font-semibold">Set your own password</h2>
      <p className="mt-1 text-sm text-slate-600">You signed in with a temporary password{user?.employeeId ? ' (for a new account this is your Employee ID)' : ''}. Choose a new one to continue.</p>
      <form onSubmit={submit} className="mt-4 grid gap-4 text-sm">
        <label className="block font-medium">
          Temporary password
          <input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputCls} />
        </label>
        <label className="block font-medium">
          New password (min 8 characters)
          <input type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={inputCls} />
        </label>
        <label className="block font-medium">
          Repeat new password
          <input type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={inputCls} />
        </label>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <button disabled={busy} className={`${btnPrimary} py-2`}>{busy ? 'Saving…' : 'Save new password'}</button>
      </form>
    </section>
  );
}
