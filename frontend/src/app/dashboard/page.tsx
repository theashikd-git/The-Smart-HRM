'use client';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError, Role } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { Logo } from '@/components/Logo';

const ROLE_INFO: Record<Role, { label: string; blurb: string; sections: string[] }> = {
  EMPLOYEE: { label: 'Employee', blurb: 'View your attendance and leave balance, and request leave.', sections: ['My Dashboard', 'My Attendance', 'My Leave'] },
  SUPERVISOR: { label: 'Supervisor', blurb: 'Approve leave and view attendance for your department team.', sections: ['Dashboard', 'Team Attendance', 'Leave Approvals'] },
  MANAGER: { label: 'Manager', blurb: 'Approve leave, view your team, plan the duty roster.', sections: ['Dashboard', 'Team Attendance', 'Leave Approvals', 'Duty Roster'] },
  HR: { label: 'HR', blurb: 'Manage employees, departments, devices, leave policy and roster approvals.', sections: ['Dashboard', 'Employees', 'Attendance', 'Leave', 'Roster Approvals', 'Reports'] },
  ADMIN: { label: 'Administrator', blurb: 'Full system access.', sections: ['Dashboard', 'Employees', 'Attendance', 'Leave', 'Roster Approvals', 'Reports', 'Audit Log'] },
  DIRECTOR: { label: 'Director', blurb: 'Read-only, hospital-wide monitoring of attendance and leave.', sections: ['Dashboard', 'Attendance', 'Leave'] },
};

export default function Dashboard() {
  const router = useRouter();
  const { ready, token, user, logout } = useAuth();

  useEffect(() => {
    if (ready && !token) router.replace('/login');
  }, [ready, token, router]);

  if (!ready || !token || !user) return null;
  const info = ROLE_INFO[user.role];

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b bg-white px-6 py-3">
        <Logo size={36} />
        <div className="flex items-center gap-4 text-sm">
          <span className="text-slate-600">{user.name} · <strong>{info.label}</strong></span>
          <button onClick={() => { logout(); router.replace('/login'); }} className="rounded-md border px-3 py-1.5 hover:bg-slate-100">
            Log out
          </button>
        </div>
      </header>

      <div className="mx-auto grid max-w-5xl gap-6 p-6 md:grid-cols-[220px_1fr]">
        <nav aria-label="Main navigation" className="rounded-lg border bg-white p-3">
          <ul className="space-y-1 text-sm">
            {info.sections.map((s, i) => (
              <li key={s} className={`rounded-md px-3 py-2 ${i === 0 ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-400'}`} title={i === 0 ? '' : 'Coming in a later module'}>
                {s}
              </li>
            ))}
          </ul>
        </nav>

        <main className="space-y-6">
          <section className="rounded-lg border bg-white p-6">
            <h1 className="text-xl font-semibold">Welcome, {user.name}</h1>
            <p className="mt-1 text-slate-600">{info.blurb}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-slate-500">Role</dt><dd className="font-medium">{info.label}</dd></div>
              <div><dt className="text-slate-500">{user.employeeId ? 'Employee ID' : 'Email'}</dt><dd className="font-medium">{user.employeeId ?? user.email}</dd></div>
            </dl>
            <p className="mt-4 text-sm text-slate-500">This is the Foundation portal shell. Module screens appear here as they are built.</p>
          </section>
          <ChangePassword token={token} />
        </main>
      </div>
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

  const input = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-brand-500';
  return (
    <section className="rounded-lg border bg-white p-6">
      <h2 className="text-lg font-semibold">Change password</h2>
      <form onSubmit={submit} className="mt-3 grid max-w-sm gap-3 text-sm">
        <label>Current password<input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={input} /></label>
        <label>New password (min 8 characters)<input type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={input} /></label>
        {msg && <p role="status" className={msg.ok ? 'text-brand-700' : 'text-red-700'}>{msg.text}</p>}
        <button disabled={busy} className="w-fit rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700 disabled:opacity-60">Update password</button>
      </form>
    </section>
  );
}
