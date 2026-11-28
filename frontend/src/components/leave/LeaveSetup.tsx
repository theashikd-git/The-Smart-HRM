'use client';
import { FormEvent, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Employee } from '@/lib/hr';
import { CATEGORIES, KIND_LABEL, LeaveCategory, LeaveKind, LeavePolicyCell, LeaveType, Workflow } from '@/lib/leave';
import { Badge, btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Modal, Notice, NoticeBar } from '@/components/ui';

// ------------------------------------------------------------ leave policy

type Cell = { days: string; carry: boolean; max: string };

export function LeavePolicyTab({ token, canManage, onNotice }: { token: string; canManage: boolean; onNotice: (n: Notice) => void }) {
  const qc = useQueryClient();
  const types = useQuery({ queryKey: ['leave-types'], queryFn: () => api<LeaveType[]>('/leave/types', { token }) });
  const policies = useQuery({ queryKey: ['leave-policies'], queryFn: () => api<LeavePolicyCell[]>('/leave/policies', { token }) });
  const [edit, setEdit] = useState<Record<string, Cell> | null>(null);
  const [typeForm, setTypeForm] = useState<LeaveType | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = (types.data ?? []).filter((t) => t.kind !== 'UNPAID' && t.kind !== 'COMPENSATORY');
  const key = (t: number, c: LeaveCategory) => `${t}:${c}`;
  const cell = (t: number, c: LeaveCategory) => (policies.data ?? []).find((p) => p.leaveTypeId === t && p.category === c);

  function startEdit() {
    const m: Record<string, Cell> = {};
    for (const t of rows) for (const c of CATEGORIES) {
      const p = cell(t.id, c.id);
      m[key(t.id, c.id)] = { days: p ? String(p.daysPerYear) : '', carry: p?.carryForward ?? false, max: p?.maxCarryForward ? String(p.maxCarryForward) : '' };
    }
    setEdit(m);
  }
  async function save() {
    if (!edit) return;
    setBusy(true);
    try {
      await api('/leave/policies', {
        token, method: 'PUT',
        body: { cells: Object.entries(edit).map(([k, v]) => { const [t, c] = k.split(':'); return { leaveTypeId: Number(t), category: c, daysPerYear: Number(v.days) || 0, carryForward: v.carry, maxCarryForward: v.carry ? Number(v.max) || 0 : 0 }; }) },
      });
      setEdit(null);
      onNotice({ ok: true, text: 'Leave policy saved. Balances use it straight away.' });
      qc.invalidateQueries({ queryKey: ['leave-policies'] });
      qc.invalidateQueries({ queryKey: ['leave-balances'] });
    } catch (err) {
      onNotice({ ok: false, text: errText(err) });
    } finally {
      setBusy(false);
    }
  }

  if (types.isError || policies.isError) return <NoticeBar notice={{ ok: false, text: errText(types.error ?? policies.error) }} />;
  if (!types.data || !policies.data) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Leave types</h3>
          {canManage && <button className={btnSecondary} onClick={() => setTypeForm('new')}>+ Add leave type</button>}
        </div>
        <div className="flex flex-wrap gap-2">
          {types.data.map((t) => (
            <button key={t.id} disabled={!canManage} onClick={() => setTypeForm(t)} className={`rounded-md border bg-white px-3 py-2 text-left text-sm ${canManage ? 'hover:border-brand-500' : ''} ${t.isActive ? '' : 'opacity-60'}`}>
              <div className="font-medium">{t.name} {t.code && <span className="font-mono text-xs text-slate-500">{t.code}</span>}</div>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {t.kind !== 'STANDARD' && <Badge>{KIND_LABEL[t.kind]}</Badge>}
                {!t.isPaid && <Badge tone="amber">Unpaid</Badge>}
                {t.requiresDocument && <Badge>Document</Badge>}
                {!t.allowHalfDay && <Badge>No half days</Badge>}
                {!t.isActive && <Badge tone="red">Inactive</Badge>}
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold">Days per service year, by employee category</h3>
            <p className="text-sm text-slate-600">Empty = that category does not get this leave. Balances reset on each employee&apos;s hiring anniversary. Unpaid and compensatory leave need no entry.</p>
          </div>
          {canManage && !edit && <button className={btnPrimary} onClick={startEdit}>Edit policy</button>}
          {edit && (
            <div className="flex gap-2">
              <button className={btnSecondary} onClick={() => setEdit(null)}>Cancel</button>
              <button className={btnPrimary} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save policy'}</button>
            </div>
          )}
        </div>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5 font-medium">Leave type</th>
                {CATEGORIES.map((c) => <th key={c.id} className="px-3 py-2.5 font-medium">{c.label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2.5 font-medium">{t.name}</td>
                  {CATEGORIES.map((c) => {
                    const k = key(t.id, c.id);
                    if (edit) {
                      const v = edit[k];
                      const set = (patch: Partial<Cell>) => setEdit({ ...edit, [k]: { ...v, ...patch } });
                      return (
                        <td key={c.id} className="px-3 py-2">
                          <input type="number" min={0} max={365} step={0.5} value={v.days} onChange={(e) => set({ days: e.target.value })} aria-label={`${t.name} ${c.label} days`} className="w-20 rounded-md border border-slate-300 px-2 py-1" />
                          <label className="mt-1 flex items-center gap-1 text-xs">
                            <input type="checkbox" checked={v.carry} onChange={(e) => set({ carry: e.target.checked })} className="accent-brand-600" /> Carry
                            {v.carry && <input type="number" min={0.5} max={365} step={0.5} value={v.max} onChange={(e) => set({ max: e.target.value })} placeholder="max" aria-label="Most days carried" className="ml-1 w-14 rounded border border-slate-300 px-1" />}
                          </label>
                        </td>
                      );
                    }
                    const p = cell(t.id, c.id);
                    return (
                      <td key={c.id} className="px-3 py-2.5">
                        {p ? <>{p.daysPerYear} days{p.carryForward && <div className="text-xs text-slate-500">carry up to {p.maxCarryForward}</div>}</> : <span className="text-slate-300">—</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {typeForm && (
        <TypeForm token={token} type={typeForm === 'new' ? null : typeForm} onClose={() => setTypeForm(null)}
          onSaved={(t) => { setTypeForm(null); onNotice({ ok: true, text: `Leave type "${t.name}" saved.` }); qc.invalidateQueries({ queryKey: ['leave-types'] }); }} />
      )}
    </div>
  );
}

function TypeForm({ token, type, onClose, onSaved }: { token: string; type: LeaveType | null; onClose: () => void; onSaved: (t: LeaveType) => void }) {
  const [name, setName] = useState(type?.name ?? '');
  const [code, setCode] = useState(type?.code ?? '');
  const [kind, setKind] = useState<LeaveKind>(type?.kind ?? 'STANDARD');
  const [isPaid, setPaid] = useState(type?.isPaid ?? true);
  const [doc, setDoc] = useState(type?.requiresDocument ?? false);
  const [half, setHalf] = useState(type?.allowHalfDay ?? true);
  const [active, setActive] = useState(type?.isActive ?? true);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const body = { name, code: code || null, isPaid: kind === 'UNPAID' ? false : isPaid, requiresDocument: doc, allowHalfDay: half, isActive: active };
      onSaved(type ? await api<LeaveType>(`/leave/types/${type.id}`, { token, method: 'PATCH', body }) : await api<LeaveType>('/leave/types', { token, body: { ...body, kind } }));
    } catch (err) {
      setError(errText(err));
    }
  }
  const box = (label: string, v: boolean, set: (b: boolean) => void, disabled = false) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={v} onChange={(e) => set(e.target.checked)} className="h-4 w-4 accent-brand-600" /> {label}</label>
  );
  return (
    <Modal title={type ? 'Edit leave type' : 'Add leave type'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid grid-cols-[1fr_100px] gap-3">
          <Field label="Name *"><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
          <Field label="Code"><input maxLength={10} value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} /></Field>
        </div>
        <Field label="Kind" hint={type ? 'The kind cannot change.' : 'Compensatory is claimed against an overtime day; Maternity needs 2 years of service, up to 112 days; Unpaid has no balance.'}>
          <select disabled={!!type} value={kind} onChange={(e) => setKind(e.target.value as LeaveKind)} className={inputCls}>
            {(Object.keys(KIND_LABEL) as LeaveKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </Field>
        <div className="grid gap-2">
          {box('Paid', kind === 'UNPAID' ? false : isPaid, setPaid, kind === 'UNPAID')}
          {box('Needs a document', doc, setDoc)}
          {box('Half days allowed', half, setHalf)}
          {box('Active', active, setActive)}
        </div>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

// -------------------------------------------------------------- workflows

export function WorkflowsTab({ token, canManage, onNotice }: { token: string; canManage: boolean; onNotice: (n: Notice) => void }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['leave-workflows'], queryFn: () => api<Workflow[]>('/leave/workflows', { token }) });
  const people = useQuery({ queryKey: ['employees', 'all-active'], queryFn: () => api<Employee[]>('/employees?status=ACTIVE', { token }) });
  const [editing, setEditing] = useState<Workflow | null>(null);
  const approvers = (Array.isArray(people.data) ? people.data : []).filter((p) => p.role !== 'EMPLOYEE');
  const rows = Array.isArray(list.data) ? list.data : [];
  if (list.isError) return <NoticeBar notice={{ ok: false, text: errText(list.error) }} />;
  if (list.isPending) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!rows.length) return <EmptyState title="No departments" text="Add departments on the Organization screen first." />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Each department&apos;s leave requests go through these steps in order. A step is the employee&apos;s reporting superior or a specific person.
        Departments without steps, and people with no one to approve, go to HR / Admin. HR and Admin can decide at any step.
      </p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-3 py-2.5 font-medium">Department</th><th className="px-3 py-2.5 font-medium">Approval steps</th>{canManage && <th className="px-3 py-2.5" />}</tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((d) => (
              <tr key={d.id}>
                <td className="px-3 py-2.5 font-medium">{d.name}{!d.isActive && <span className="ml-2"><Badge>Inactive</Badge></span>}</td>
                <td className="px-3 py-2.5">
                  {d.leaveTiers.length ? d.leaveTiers.map((t) => `${t.level}. ${t.type === 'REPORTS_TO' ? 'Reporting superior' : t.user?.name ?? 'Unknown'}`).join('  →  ') : <span className="text-slate-500">HR / Admin</span>}
                </td>
                {canManage && <td className="px-3 py-2.5 text-right"><button className={btnSecondary} onClick={() => setEditing(d)}>Edit</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <WorkflowForm token={token} dept={editing} approvers={approvers} onClose={() => setEditing(null)}
          onSaved={() => { onNotice({ ok: true, text: `Approval steps for ${editing.name} saved. New requests use them.` }); setEditing(null); qc.invalidateQueries({ queryKey: ['leave-workflows'] }); }} />
      )}
    </div>
  );
}

function WorkflowForm({ token, dept, approvers, onClose, onSaved }: { token: string; dept: Workflow; approvers: Employee[]; onClose: () => void; onSaved: () => void }) {
  const [tiers, setTiers] = useState(dept.leaveTiers.map((t) => ({ type: t.type, userId: t.userId ? String(t.userId) : '' })));
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api(`/leave/workflows/${dept.id}`, { token, method: 'PUT', body: { tiers: tiers.map((t) => ({ type: t.type, userId: t.type === 'USER' ? Number(t.userId) : null })) } });
      onSaved();
    } catch (err) {
      setError(errText(err));
    }
  }
  return (
    <Modal title={`Leave approval: ${dept.name}`} onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-3">
        {tiers.length === 0 && <p className="text-sm text-slate-600">No steps: HR / Admin decide.</p>}
        {tiers.map((t, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <span className="mb-2 w-6 text-sm font-semibold">{i + 1}.</span>
            <Field label="Approver" className="w-52">
              <select value={t.type} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, type: e.target.value as 'REPORTS_TO' | 'USER' } : x)))} className={inputCls}>
                <option value="REPORTS_TO">Reporting superior</option>
                <option value="USER">Specific person</option>
              </select>
            </Field>
            {t.type === 'USER' && (
              <Field label="Person" className="min-w-[220px] flex-1">
                <select required value={t.userId} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, userId: e.target.value } : x)))} className={inputCls}>
                  <option value="">Choose…</option>
                  {approvers.map((p) => <option key={p.userId} value={p.userId}>{p.name} ({p.employeeId}) · {p.role.charAt(0) + p.role.slice(1).toLowerCase()}</option>)}
                </select>
              </Field>
            )}
            <button type="button" className={`${btnSecondary} mb-0.5`} onClick={() => setTiers(tiers.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        {tiers.length < 5 && <button type="button" className={`${btnSecondary} w-fit`} onClick={() => setTiers([...tiers, { type: tiers.some((x) => x.type === 'REPORTS_TO') ? 'USER' : 'REPORTS_TO', userId: '' }])}>+ Add step</button>}
        <p className="text-xs text-slate-500">HR and Admin accounts sign in by email and are not listed; HR / Admin can always decide at any step.</p>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary}>Save</button>
        </div>
      </form>
    </Modal>
  );
}
