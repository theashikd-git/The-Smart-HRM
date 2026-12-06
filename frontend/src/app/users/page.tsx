'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, Role } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Employee } from '@/lib/hr';
import { ROLE_INFO } from '@/lib/nav';
import { TempPassword } from '@/components/employees/TempPassword';
import { Badge, btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Modal, Notice, NoticeBar, PageHeader } from '@/components/ui';

interface UserRow {
  id: number; name: string; email: string | null; employeeId: string | null; role: Role;
  isActive: boolean; mustChangePassword: boolean; createdAt: string;
  employee: { id: number; status: string; department: { name: string } | null } | null;
}

const ALL_ROLES: Role[] = ['ADMIN', 'HR', 'DIRECTOR', 'MANAGER', 'SUPERVISOR', 'EMPLOYEE'];
const EMAIL_ROLES: Role[] = ['ADMIN', 'HR'];
const isEmailRole = (r: Role) => EMAIL_ROLES.includes(r);
const filterCls = 'rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';
/** Catches common typos in email domains (gmali.com, gmial.com, ...), since the email is the sign-in name. */
const DOMAIN_TYPOS: Record<string, string> = {
  'gmali.com': 'gmail.com', 'gmial.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmai.com': 'gmail.com',
  'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'outlok.com': 'outlook.com',
};
function confirmEmail(email: string) {
  const domain = email.trim().toLowerCase().split('@')[1] ?? '';
  const fix = DOMAIN_TYPOS[domain];
  return !fix || window.confirm(`"${domain}" looks like a typo for "${fix}". This email is used to sign in. Save it anyway?`);
}
type Temp = { name: string; login: string; password: string; adminLogin: boolean };

export default function UsersPage() {
  const { token, user } = useAuth();
  const qc = useQueryClient();
  const [role, setRole] = useState<Role | ''>('');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [temp, setTemp] = useState<Temp | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const { can } = usePermissions();
  const canView = can('users.view');
  const canManage = can('users.manage');
  const isAdmin = user?.role === 'ADMIN';

  const qs = new URLSearchParams();
  if (role) qs.set('role', role);
  if (search.trim()) qs.set('search', search.trim());
  const list = useQuery({
    queryKey: ['users', role, search],
    queryFn: () => api<UserRow[]>(`/users?${qs}`, { token }),
    enabled: canView,
  });
  const reset = useMutation({
    mutationFn: (u: UserRow) => api<{ temporaryPassword: string; message: string }>(`/users/${u.id}/reset-password`, { token, method: 'POST' }),
    onSuccess: (r, u) => {
      setNotice({ ok: true, text: r.message });
      setTemp({ name: u.name, login: (isEmailRole(u.role) ? u.email : u.employeeId) ?? '', password: r.temporaryPassword, adminLogin: isEmailRole(u.role) });
      qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (e) => setNotice({ ok: false, text: errText(e) }),
  });

  if (!canView) return <EmptyState title="No access" text="Your role does not have permission to view user accounts." />;
  const rows = Array.isArray(list.data) ? list.data : [];
  // HR cannot change Administrator accounts (also enforced by the server)
  const canEdit = (u: UserRow) => canManage && u.id !== user!.id && (isAdmin || u.role !== 'ADMIN');

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users & Roles"
        text="Every login account and its role. Everyone gets a temporary password and must set their own at first sign-in."
        actions={canManage && <button className={btnPrimary} onClick={() => setAdding(true)}>+ Add user</button>}
      />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}
      {temp && <TempPassword name={temp.name} employeeId={temp.login} password={temp.password} adminLogin={temp.adminLogin} />}

      <div className="flex flex-wrap items-center gap-3">
        <select value={role} onChange={(e) => setRole(e.target.value as Role | '')} className={filterCls} aria-label="Filter by role">
          <option value="">All roles</option>
          {ALL_ROLES.map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}
        </select>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or Employee ID" className={`${filterCls} w-full max-w-xs`} aria-label="Search users" />
      </div>

      {list.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(list.error) }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No users found" text="Try another role or search." />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Signs in with</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Employee profile</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((u) => (
                <tr key={u.id} className={u.isActive ? '' : 'text-slate-500'}>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">{u.name}{u.id === user!.id && <span className="ml-2 text-xs font-normal text-slate-500">(you)</span>}</td>
                  <td className="px-4 py-3 font-mono text-xs">{isEmailRole(u.role) ? u.email : u.employeeId}</td>
                  <td className="px-4 py-3"><Badge tone={isEmailRole(u.role) ? 'amber' : 'slate'}>{ROLE_INFO[u.role].label}</Badge></td>
                  <td className="px-4 py-3">
                    {u.employee ? (
                      <Link href={`/employees/${u.employee.id}`} className="text-brand-700 hover:underline">
                        {u.employeeId}{u.employee.department ? ` · ${u.employee.department.name}` : ''}
                      </Link>
                    ) : <span className="text-slate-400">None</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {u.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="red">Inactive</Badge>}
                      {u.mustChangePassword && <Badge tone="amber">Must change password</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {canEdit(u) && (
                      <div className="flex justify-end gap-2 whitespace-nowrap">
                        <button className={btnSecondary} onClick={() => setEditing(u)}>Edit</button>
                        <button
                          className={btnSecondary}
                          disabled={reset.isPending}
                          onClick={() => window.confirm(`Give ${u.name} a new temporary password? Their current password stops working.`) && reset.mutate(u)}
                        >
                          Reset password
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <AddUser
          token={token!}
          isAdmin={isAdmin}
          onClose={() => setAdding(false)}
          onSaved={(r) => {
            setAdding(false);
            setNotice({ ok: true, text: `${r.user.name} can now sign in as ${ROLE_INFO[r.user.role].label}.` });
            setTemp({ name: r.user.name, login: r.user.email ?? '', password: r.temporaryPassword, adminLogin: true });
            qc.invalidateQueries({ queryKey: ['users'] });
          }}
        />
      )}
      {editing && (
        <EditUser
          token={token!}
          target={editing}
          isAdmin={isAdmin}
          onClose={() => setEditing(null)}
          onSaved={(u) => {
            setEditing(null);
            setNotice({ ok: true, text: `${u.name} saved.` });
            qc.invalidateQueries({ queryKey: ['users'] });
            qc.invalidateQueries({ queryKey: ['employees'] });
          }}
        />
      )}
    </div>
  );
}

function AddUser({ token, isAdmin, onClose, onSaved }: {
  token: string; isAdmin: boolean; onClose: () => void;
  onSaved: (r: { user: UserRow; temporaryPassword: string }) => void;
}) {
  const router = useRouter();
  const [role, setRole] = useState<Role>('HR');
  const [link, setLink] = useState(false);
  const [employeeRecordId, setEmployeeRecordId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const people = useQuery({
    queryKey: ['employees', 'all-active'],
    queryFn: () => api<Employee[]>('/employees?status=ACTIVE', { token }),
    enabled: link,
  });
  const roles = ALL_ROLES.filter((r) => isAdmin || r !== 'ADMIN');
  const emailRole = isEmailRole(role);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!emailRole) return router.push(`/employees/new?role=${role}`);
    if (!confirmEmail(email)) return;
    setBusy(true);
    setError('');
    try {
      const body = link ? { role, email, employeeRecordId: Number(employeeRecordId) } : { role, email, name };
      onSaved(await api<{ user: UserRow; temporaryPassword: string }>('/users', { token, body }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  const candidates = (Array.isArray(people.data) ? people.data : []).filter((p) => !isEmailRole(p.role));

  return (
    <Modal title="Add user" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Role *">
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputCls}>
            {roles.map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}
          </select>
        </Field>
        {!emailRole ? (
          <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-600">
            {ROLE_INFO[role].label} accounts sign in with an Employee ID and need an employee profile (department, shift, device).
            Continue to <strong>Add employee</strong> with this role already chosen. The Employee ID becomes the username and first password.
          </p>
        ) : (
          <>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={link} onChange={(e) => setLink(e.target.checked)} className="h-4 w-4 accent-brand-600" />
              Give an existing employee this access
            </label>
            {link ? (
              <Field label="Employee *" hint="They keep their employee profile and sign in on the Administrator Login tab from now on.">
                <select required value={employeeRecordId} onChange={(e) => setEmployeeRecordId(e.target.value)} className={inputCls}>
                  <option value="">{people.isPending ? 'Loading…' : 'Choose an employee'}</option>
                  {candidates.map((p) => <option key={p.id} value={p.id}>{p.employeeId} · {p.name}</option>)}
                </select>
              </Field>
            ) : (
              <Field label="Full name *"><input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
            )}
            <Field label="Email *" hint="Used to sign in. A temporary password is shown after saving.">
              <input type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
            </Field>
          </>
        )}
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{!emailRole ? 'Continue to Add employee' : busy ? 'Saving…' : 'Create user'}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditUser({ token, target, isAdmin, onClose, onSaved }: {
  token: string; target: UserRow; isAdmin: boolean; onClose: () => void; onSaved: (u: UserRow) => void;
}) {
  const [name, setName] = useState(target.name);
  const [email, setEmail] = useState(target.email ?? '');
  const [role, setRole] = useState<Role>(target.role);
  const [isActive, setIsActive] = useState(target.isActive);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // without an employee profile only HR/Admin make sense; with one, any role
  const roles = (target.employee ? ALL_ROLES : EMAIL_ROLES).filter((r) => isAdmin || r !== 'ADMIN');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body: Record<string, unknown> = {};
    if (name !== target.name) body.name = name;
    const newEmail = email.trim().toLowerCase();
    if (!newEmail && isEmailRole(role)) {
      setBusy(false);
      return setError('HR and Administrator accounts need an email to sign in.');
    }
    if (newEmail && newEmail !== (target.email ?? '') && !confirmEmail(newEmail)) { setBusy(false); return; }
    if (newEmail !== (target.email ?? '')) body.email = newEmail || null; // empty clears it (Employee ID logins only)
    if (role !== target.role) body.role = role;
    if (!target.employee && isActive !== target.isActive) body.isActive = isActive;
    if (!Object.keys(body).length) {
      setBusy(false);
      return setError('Nothing changed, so nothing was saved.');
    }
    try {
      onSaved(await api<UserRow>(`/users/${target.id}`, { token, method: 'PATCH', body }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Edit ${target.name}`} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Full name *"><input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
        <Field label="Role *" hint={target.employee ? (isEmailRole(role) && !isEmailRole(target.role) ? 'They will sign in on the Administrator Login tab with this email and their current password (use Reset password to give them a new one).' : 'HR and Administrator sign in with email; the other roles with their Employee ID.') : undefined}>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputCls}>
            {roles.map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}
          </select>
        </Field>
        {(isEmailRole(role) || target.email) && (
          <Field label={isEmailRole(role) ? 'Email *' : 'Email'}>
            <input type="email" required={isEmailRole(role)} maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
          </Field>
        )}
        {target.employee ? (
          <p className="text-xs text-slate-500">To deactivate this person, use Resign on their employee page so attendance and devices stay in step.</p>
        ) : (
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4 accent-brand-600" />
            Account is active (can sign in)
          </label>
        )}
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
