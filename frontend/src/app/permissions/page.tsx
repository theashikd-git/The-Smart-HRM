'use client';
import { Fragment, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, Role } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { ROLE_INFO } from '@/lib/nav';
import { PermissionOverview, usePermissions } from '@/lib/permissions';
import { btnPrimary, btnSecondary, EmptyState, errText, Notice, NoticeBar, PageHeader } from '@/components/ui';

const ORDER: Role[] = ['ADMIN', 'HR', 'DIRECTOR', 'MANAGER', 'SUPERVISOR', 'EMPLOYEE'];
type Change = { role: Role; permission: string; allowed: boolean };
const k = (role: Role, perm: string) => `${role}|${perm}`;

export default function PermissionsPage() {
  const { token } = useAuth();
  const qc = useQueryClient();
  const { can, ready } = usePermissions();
  const allowed = can('permissions.manage');
  const [edits, setEdits] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<Notice>(null);

  const q = useQuery({
    queryKey: ['permissions', 'overview'],
    queryFn: () => api<PermissionOverview>('/permissions', { token }),
    enabled: allowed,
  });
  const done = (r: PermissionOverview & { message: string }) => {
    setEdits({});
    setNotice({ ok: true, text: r.message });
    qc.setQueryData(['permissions', 'overview'], r);
    qc.invalidateQueries({ queryKey: ['permissions', 'me'] });
  };
  const save = useMutation({
    mutationFn: (changes: Change[]) => api<PermissionOverview & { message: string }>('/permissions', { token, method: 'PUT', body: { changes } }),
    onSuccess: done,
    onError: (e) => setNotice({ ok: false, text: errText(e) }),
  });
  const reset = useMutation({
    mutationFn: () => api<PermissionOverview & { message: string }>('/permissions/reset', { token, method: 'POST' }),
    onSuccess: done,
    onError: (e) => setNotice({ ok: false, text: errText(e) }),
  });

  const data = q.data;
  const granted = useMemo(() => {
    const m = new Set<string>();
    if (data) for (const r of ORDER) for (const p of data.granted[r] ?? []) m.add(k(r, p));
    return m;
  }, [data]);
  const modules = useMemo(() => {
    const out: { module: string; items: PermissionOverview['permissions'] }[] = [];
    for (const p of data?.permissions ?? []) {
      const g = out.find((x) => x.module === p.module);
      if (g) g.items.push(p); else out.push({ module: p.module, items: [p] });
    }
    return out;
  }, [data]);

  if (ready && !allowed) return <EmptyState title="No access" text="Only Administrators change role permissions." />;
  if (q.isError) return <NoticeBar notice={{ ok: false, text: errText(q.error) }} />;
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;

  const value = (role: Role, perm: string) => (k(role, perm) in edits ? edits[k(role, perm)] : granted.has(k(role, perm)));
  const toggle = (role: Role, perm: string) => {
    const key = k(role, perm);
    const next = !value(role, perm);
    setEdits((e) => {
      const copy = { ...e };
      if (next === granted.has(key)) delete copy[key]; else copy[key] = next;
      return copy;
    });
  };
  const changes: Change[] = Object.entries(edits).map(([key, allowedNow]) => {
    const [role, permission] = key.split('|');
    return { role: role as Role, permission, allowed: allowedNow };
  });
  const customised = data.permissions.some((p) => ORDER.some((r) => r !== 'ADMIN' && granted.has(k(r, p.key)) !== p.defaults.includes(r)));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Roles & Permissions"
        text="Choose what each role may view and do. The server checks these on every request; menus and buttons follow them. Data scope still applies: Managers and Supervisors only see their own department, a Supervisor never sees a Manager, and Employees only see themselves."
        actions={
          <>
            <button
              className={btnSecondary}
              disabled={reset.isPending || !customised}
              onClick={() => window.confirm('Put every role back to the default permissions?') && reset.mutate()}
            >
              Reset to defaults
            </button>
            <button className={btnPrimary} disabled={!changes.length || save.isPending} onClick={() => save.mutate(changes)}>
              {save.isPending ? 'Saving…' : changes.length ? `Save ${changes.length} change${changes.length === 1 ? '' : 's'}` : 'Saved'}
            </button>
          </>
        }
      />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}

      <div className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="sticky top-0 border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Permission</th>
              {ORDER.map((r) => <th key={r} className="px-3 py-3 text-center font-medium">{ROLE_INFO[r].label}</th>)}
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => (
              <Fragment key={m.module}>
                <tr className="border-t bg-slate-50/60">
                  <td colSpan={ORDER.length + 1} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600">{m.module}</td>
                </tr>
                {m.items.map((p) => (
                  <tr key={p.key} className="border-t">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">{p.label}</div>
                      {(p.description || p.adminOnly) && (
                        <div className="text-xs text-slate-500">{p.adminOnly ? 'Administrators only. ' : ''}{p.description}</div>
                      )}
                    </td>
                    {ORDER.map((r) => {
                      const locked = r === 'ADMIN' || p.adminOnly;
                      const on = value(r, p.key);
                      const changed = k(r, p.key) in edits;
                      const offDefault = !locked && on !== p.defaults.includes(r);
                      return (
                        <td key={r} className={`px-3 py-2.5 text-center ${changed ? 'bg-amber-50' : ''}`}>
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-brand-600 disabled:opacity-50"
                            checked={on}
                            disabled={locked}
                            onChange={() => toggle(r, p.key)}
                            aria-label={`${ROLE_INFO[r].label}: ${p.label}`}
                            title={r === 'ADMIN' ? 'Administrators always have every permission' : p.adminOnly ? 'Administrators only' : offDefault ? 'Changed from the default' : undefined}
                          />
                          {offDefault && <span className="ml-1 align-middle text-[10px] font-semibold text-amber-700" title="Changed from the default">●</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        ● = different from the default. Administrators always keep every permission so the system cannot be locked out. Every change is written to the audit log.
        Signed-in users get new permissions within a minute, or at once after refreshing the page.
      </p>
    </div>
  );
}
