'use client';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Department, Designation, Employee, Ref } from '@/lib/hr';
import { localToday, Policy, PolicyKind, ResetMode, ruleText, WindowUnit } from '@/lib/attendance';
import { Badge, btnDanger, btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Modal, Notice, NoticeBar } from '@/components/ui';

export function PoliciesTab({ token, canManage, onNotice }: { token: string; canManage: boolean; onNotice: (n: Notice) => void }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Policy | 'new' | null>(null);
  const list = useQuery({ queryKey: ['policies'], queryFn: () => api<Policy[]>('/attendance-policies', { token }) });
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }) });
  const desigs = useQuery({ queryKey: ['designations'], queryFn: () => api<Designation[]>('/designations', { token }) });
  const people = useQuery({ queryKey: ['employees', 'all-active'], queryFn: () => api<Employee[]>('/employees?status=ACTIVE', { token }) });
  const names = {
    dept: new Map((depts.data ?? []).map((d) => [d.id, d.name])),
    desig: new Map((desigs.data ?? []).map((d) => [d.id, d.name])),
    emp: new Map((Array.isArray(people.data) ? people.data : []).map((e) => [e.id, `${e.name} (${e.employeeId})`])),
  };
  const act = useMutation({
    mutationFn: ({ p, action }: { p: Policy; action: 'activate' | 'deactivate' | 'delete' }) =>
      action === 'delete'
        ? api<{ message: string }>(`/attendance-policies/${p.id}`, { token, method: 'DELETE' })
        : api<{ message: string }>(`/attendance-policies/${p.id}/${action}`, { token, body: {} }),
    onSuccess: (r) => { onNotice({ ok: true, text: r.message }); qc.invalidateQueries({ queryKey: ['policies'] }); },
    onError: (e) => onNotice({ ok: false, text: errText(e) }),
  });
  const rows = Array.isArray(list.data) ? list.data : [];

  function covers(p: Policy) {
    const parts: string[] = [];
    if (p.employeeIds.length) parts.push(p.employeeIds.map((i) => names.emp.get(i) ?? `#${i}`).join(', '));
    if (p.designationIds.length) parts.push(p.designationIds.map((i) => names.desig.get(i) ?? `#${i}`).join(', '));
    if (p.departmentIds.length) parts.push(p.departmentIds.map((i) => names.dept.get(i) ?? `#${i}`).join(', '));
    if (p.appliesToAll) parts.push(parts.length ? 'Everyone else' : 'Everyone');
    const except = p.exceptEmployeeIds.length ? ` · Except ${p.exceptEmployeeIds.map((i) => names.emp.get(i) ?? `#${i}`).join(', ')}` : '';
    return parts.join(' · ') + except;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-600">
          Grace and late arrivals add up to <b>policy absent</b> days. Each one is a separate record on the last arrival of its group;
          the arrivals keep their own status. When several policies match someone, the most specific wins: employee, then designation,
          then department, then everyone. Exempt employees never get policy absent days.
        </p>
        {canManage && <button className={btnPrimary} onClick={() => setEditing('new')}>+ Add policy</button>}
      </div>
      {list.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(list.error) }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No policies yet" text="Without a policy, late and grace arrivals are only reported. Add one such as: every 3 late days in a month = 1 absent day." />
      ) : (
        <ul className="space-y-3">
          {rows.map((p) => (
            <li key={p.id} className="rounded-lg border bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{p.name}</span>
                    <Badge tone={p.kind === 'LATE' ? 'red' : 'amber'}>{p.kind === 'LATE' ? 'Late rule' : 'Grace rule'}</Badge>
                    {!p.isActive && <Badge>Inactive</Badge>}
                    {p.version > 1 && <span className="text-xs text-slate-500">Version {p.version}</span>}
                  </div>
                  <p className="mt-1 text-sm text-slate-700">{ruleText(p)}</p>
                  <p className="mt-0.5 text-xs text-slate-500">Covers: {covers(p) || '—'}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    From {p.effectiveFrom} · {p.absences} policy absent day{p.absences === 1 ? '' : 's'} so far
                    {p.versions.length > 1 && ` · earlier versions: ${p.versions.filter((v) => v.id !== p.id).map((v) => `v${v.version} ${v.effectiveFrom}–${v.effectiveTo}`).join(', ')}`}
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <button className={btnSecondary} onClick={() => setEditing(p)}>Edit</button>
                    <button className={btnSecondary} disabled={act.isPending} onClick={() => act.mutate({ p, action: p.isActive ? 'deactivate' : 'activate' })}>{p.isActive ? 'Deactivate' : 'Activate'}</button>
                    {p.absences === 0 && <button className={btnDanger} disabled={act.isPending} onClick={() => window.confirm(`Delete policy "${p.name}"?`) && act.mutate({ p, action: 'delete' })}>Delete</button>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <PolicyForm
          token={token}
          policy={editing === 'new' ? null : editing}
          departments={(depts.data ?? []).map((d) => ({ id: d.id, name: d.name }))}
          designations={(desigs.data ?? []).map((d) => ({ id: d.id, name: d.name }))}
          people={(Array.isArray(people.data) ? people.data : []).map((e) => ({ id: e.id, name: `${e.name} (${e.employeeId})` }))}
          onClose={() => setEditing(null)}
          onSaved={(p) => {
            setEditing(null);
            onNotice({ ok: true, text: p.message ?? `Policy "${p.name}" saved. It applies to days processed from now on; use Recalculate for earlier days.` });
            qc.invalidateQueries({ queryKey: ['policies'] });
          }}
        />
      )}
    </div>
  );
}

function Picker({ label, options, value, onChange }: { label: string; options: Ref[]; value: number[]; onChange: (v: number[]) => void }) {
  const left = options.filter((o) => !value.includes(o.id));
  return (
    <div className="text-sm font-medium">
      {label}
      <div className="mt-1 flex flex-wrap gap-1.5">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-normal">
            {options.find((o) => o.id === id)?.name ?? `#${id}`}
            <button type="button" aria-label="Remove" className="text-slate-500 hover:text-slate-900" onClick={() => onChange(value.filter((x) => x !== id))}>✕</button>
          </span>
        ))}
        <select value="" onChange={(e) => e.target.value && onChange([...value, Number(e.target.value)])} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-normal">
          <option value="">+ Add…</option>
          {left.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </div>
    </div>
  );
}

function PolicyForm({ token, policy, departments, designations, people, onClose, onSaved }: {
  token: string; policy: Policy | null; departments: Ref[]; designations: Ref[]; people: Ref[];
  onClose: () => void; onSaved: (p: Policy) => void;
}) {
  const counted = !!policy && policy.absences > 0;
  const [name, setName] = useState(policy?.name ?? '');
  const [kind, setKind] = useState<PolicyKind>(policy?.kind ?? 'LATE');
  const [effectiveFrom, setEffectiveFrom] = useState(policy?.effectiveFrom ?? `${localToday().slice(0, 8)}01`);
  const [newVersionFrom, setNewVersionFrom] = useState(localToday());
  const [freeCount, setFreeCount] = useState(String(policy?.freeCount ?? 3));
  const [perAbsent, setPerAbsent] = useState(String(policy?.perAbsent ?? 3));
  const [windowLength, setWindowLength] = useState(String(policy?.windowLength ?? 1));
  const [windowUnit, setWindowUnit] = useState<WindowUnit>(policy?.windowUnit ?? 'MONTHS');
  const [resetMode, setResetMode] = useState<ResetMode>(policy?.resetMode ?? 'WINDOW');
  const [resetDays, setResetDays] = useState(String(policy?.resetDays ?? 30));
  const [appliesToAll, setAll] = useState(policy?.appliesToAll ?? true);
  const [departmentIds, setDepts] = useState<number[]>(policy?.departmentIds ?? []);
  const [designationIds, setDesigs] = useState<number[]>(policy?.designationIds ?? []);
  const [employeeIds, setEmps] = useState<number[]>(policy?.employeeIds ?? []);
  const [exceptEmployeeIds, setExcept] = useState<number[]>(policy?.exceptEmployeeIds ?? []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const rules = {
    freeCount: kind === 'GRACE' ? Number(freeCount) || 0 : undefined,
    perAbsent: Number(perAbsent) || 1, windowLength: Number(windowLength) || 1, windowUnit, resetMode,
    resetDays: resetMode === 'EVERY_N_DAYS' ? Number(resetDays) || 1 : undefined,
    appliesToAll, departmentIds, designationIds, employeeIds, exceptEmployeeIds,
  };
  const rulesChanged = !!policy && (
    (kind === 'GRACE' && rules.freeCount !== policy.freeCount) || rules.perAbsent !== policy.perAbsent || rules.windowLength !== policy.windowLength ||
    windowUnit !== policy.windowUnit || resetMode !== policy.resetMode || (resetMode === 'EVERY_N_DAYS' && rules.resetDays !== policy.resetDays) ||
    appliesToAll !== policy.appliesToAll || [departmentIds, designationIds, employeeIds, exceptEmployeeIds].some((v, i) =>
      [...v].sort().join() !== [...[policy.departmentIds, policy.designationIds, policy.employeeIds, policy.exceptEmployeeIds][i]].sort().join())
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const saved = policy
        ? await api<Policy>(`/attendance-policies/${policy.id}`, {
            token, method: 'PATCH',
            body: { name, ...rules, ...(counted ? (rulesChanged ? { newVersionFrom } : {}) : { effectiveFrom }) },
          })
        : await api<Policy>('/attendance-policies', { token, body: { name, kind, effectiveFrom, ...rules } });
      onSaved(saved);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={policy ? 'Edit policy' : 'Add policy'} onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
          <Field label="Name *"><input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Late rule (all staff)" className={inputCls} /></Field>
          {counted ? (
            rulesChanged ? (
              <Field label="New rules start on *" hint="Earlier days keep the current rules.">
                <input type="date" required min={policy!.effectiveFrom} value={newVersionFrom} onChange={(e) => setNewVersionFrom(e.target.value)} className={inputCls} />
              </Field>
            ) : (
              <Field label="Effective from"><input disabled value={policy!.effectiveFrom} className={inputCls} /></Field>
            )
          ) : (
            <Field label="Effective from *"><input type="date" required value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className={inputCls} /></Field>
          )}
        </div>
        {!policy && (
          <div className="inline-flex w-fit rounded-md border p-0.5 text-sm" role="group" aria-label="Policy type">
            {(['LATE', 'GRACE'] as PolicyKind[]).map((k) => (
              <button type="button" key={k} onClick={() => setKind(k)} className={`rounded px-3 py-1.5 ${kind === k ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600'}`}>
                {k === 'LATE' ? 'Late rule' : 'Grace rule'}
              </button>
            ))}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-4">
          {kind === 'GRACE' && (
            <Field label="Free grace arrivals" hint="Per window"><input type="number" min={0} max={31} value={freeCount} onChange={(e) => setFreeCount(e.target.value)} className={inputCls} /></Field>
          )}
          <Field label={kind === 'GRACE' ? 'Then every' : 'Every'} hint={kind === 'GRACE' ? 'extra grace = 1 absent' : 'late days = 1 absent'}>
            <input type="number" required min={1} max={31} value={perAbsent} onChange={(e) => setPerAbsent(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Window"><input type="number" required min={1} max={366} value={windowLength} onChange={(e) => setWindowLength(e.target.value)} className={inputCls} /></Field>
          <Field label="Unit">
            <select value={windowUnit} onChange={(e) => setWindowUnit(e.target.value as WindowUnit)} className={inputCls}>
              <option value="MONTHS">Calendar months</option>
              <option value="WEEKS">Weeks</option>
              <option value="DAYS">Days</option>
            </select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <Field label="Counters reset" hint="Leftover arrivals carry over until the reset.">
            <select value={resetMode} onChange={(e) => setResetMode(e.target.value as ResetMode)} className={inputCls}>
              <option value="WINDOW">At each new window</option>
              <option value="EVERY_N_DAYS">Every N days</option>
              <option value="NEVER">Never</option>
            </select>
          </Field>
          {resetMode === 'EVERY_N_DAYS' && (
            <Field label="Days"><input type="number" required min={1} max={366} value={resetDays} onChange={(e) => setResetDays(e.target.value)} className={inputCls} /></Field>
          )}
        </div>
        <p className="-mt-1 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">
          {ruleText({ kind, freeCount: Number(freeCount) || 0, perAbsent: Number(perAbsent) || 1, windowUnit, windowLength: Number(windowLength) || 1, resetMode, resetDays: Number(resetDays) || 1 })}
        </p>

        <fieldset className="grid gap-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Who it covers</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={appliesToAll} onChange={(e) => setAll(e.target.checked)} className="h-4 w-4 accent-brand-600" /> Everyone
          </label>
          <Picker label="Departments" options={departments} value={departmentIds} onChange={setDepts} />
          <Picker label="Designations" options={designations} value={designationIds} onChange={setDesigs} />
          <Picker label="Employees" options={people} value={employeeIds} onChange={setEmps} />
          <Picker label="Except" options={people} value={exceptEmployeeIds} onChange={setExcept} />
        </fieldset>

        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : counted && rulesChanged ? 'Save as new version' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
