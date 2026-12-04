'use client';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { DAYS, Department, hours, Shift, ShiftType } from '@/lib/hr';
import { Badge, btnDanger, btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Modal, Notice, NoticeBar, PageHeader } from '@/components/ui';

export default function ShiftsPage() {
  const { token, user } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Shift | 'new' | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const { can } = usePermissions();
  const canManage = can('shifts.manage');
  const list = useQuery({ queryKey: ['shifts'], queryFn: () => api<Shift[]>('/shifts', { token }), enabled: !!token });
  const del = useMutation({
    mutationFn: (s: Shift) => api<{ message: string }>(`/shifts/${s.id}`, { token, method: 'DELETE' }),
    onSuccess: (r) => { setNotice({ ok: true, text: r.message }); qc.invalidateQueries({ queryKey: ['shifts'] }); },
    onError: (e) => setNotice({ ok: false, text: errText(e) }),
  });
  const rows = Array.isArray(list.data) ? list.data : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Shifts"
        text="Fixed shifts have a start and end time (overnight is fine). Flexible shifts only need a number of working hours."
        actions={canManage && <button className={btnPrimary} onClick={() => setEditing('new')}>+ Add shift</button>}
      />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}
      {list.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(list.error) }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No shifts yet" text="Add shifts such as Morning 08:00–14:00, Night 22:00–06:00 or a flexible 8-hour shift." />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Shift</th>
                <th className="px-4 py-3 font-medium">Department</th>
                <th className="px-4 py-3 font-medium">Time</th>
                <th className="px-4 py-3 font-medium">Work</th>
                <th className="px-4 py-3 font-medium">Grace / OT</th>
                <th className="px-4 py-3 font-medium">Weekly off</th>
                <th className="px-4 py-3 font-medium">Employees</th>
                {canManage && <th className="px-4 py-3 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{s.name} {s.code && <span className="ml-1 font-mono text-xs text-slate-500">{s.code}</span>}</div>
                    <div className="mt-0.5 flex gap-1">
                      <Badge>{s.type === 'FIXED' ? 'Fixed' : 'Flexible'}</Badge>
                      {s.overnight && <Badge tone="amber">Overnight</Badge>}
                      {!s.isActive && <Badge tone="red">Inactive</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">{s.department?.name ?? <span className="text-slate-500">General</span>}</td>
                  <td className="px-4 py-3 font-mono text-xs">{s.startTime && s.endTime ? `${s.startTime} – ${s.endTime}` : 'Any time'}</td>
                  <td className="px-4 py-3">{hours(s.workMinutes)}{s.breakMinutes ? <span className="text-xs text-slate-500"> (break {s.breakMinutes}m)</span> : null}</td>
                  <td className="px-4 py-3">
                    {s.type === 'FIXED' ? `${s.graceMinutes} min` : '—'}
                    {s.overtimeAfterMinutes ? <div className="text-xs text-slate-500">OT after {hours(s.overtimeAfterMinutes)}</div> : null}
                  </td>
                  <td className="px-4 py-3">{s.weeklyOffDays.length ? s.weeklyOffDays.map((d) => DAYS[d]).join(', ') : 'None'}</td>
                  <td className="px-4 py-3">{s._count.employees}</td>
                  {canManage && (
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button className={btnSecondary} onClick={() => setEditing(s)}>Edit</button>
                        <button className={btnDanger} disabled={del.isPending} onClick={() => window.confirm(`Delete shift "${s.name}"?`) && del.mutate(s)}>Delete</button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <ShiftForm
          token={token!}
          shift={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(s) => {
            setEditing(null);
            setNotice({ ok: true, text: `Shift "${s.name}" saved.` });
            qc.invalidateQueries({ queryKey: ['shifts'] });
          }}
        />
      )}
    </div>
  );
}

function ShiftForm({ token, shift, onClose, onSaved }: { token: string; shift: Shift | null; onClose: () => void; onSaved: (s: Shift) => void }) {
  const [name, setName] = useState(shift?.name ?? '');
  const [code, setCode] = useState(shift?.code ?? '');
  const [type, setType] = useState<ShiftType>(shift?.type ?? 'FIXED');
  const [start, setStart] = useState(shift?.startTime ?? '08:00');
  const [end, setEnd] = useState(shift?.endTime ?? '16:00');
  const [required, setRequired] = useState(String((shift?.requiredMinutes ?? 480) / 60));
  const [grace, setGrace] = useState(String(shift?.graceMinutes ?? 10));
  const [brk, setBrk] = useState(String(shift?.breakMinutes ?? 0));
  const [off, setOff] = useState<number[]>(shift?.weeklyOffDays ?? []);
  const [isActive, setActive] = useState(shift?.isActive ?? true);
  const [deptId, setDeptId] = useState(shift?.departmentId ? String(shift.departmentId) : '');
  const [ot, setOt] = useState(shift?.overtimeAfterMinutes ? String(shift.overtimeAfterMinutes / 60) : '');
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }) });
  const deptRows = (Array.isArray(depts.data) ? depts.data : []).filter((d) => d.isActive || d.id === shift?.departmentId);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const flex = type === 'FLEXIBLE';
    const body = {
      name, code: code || (shift ? null : undefined), type,
      startTime: start || (shift ? null : undefined), endTime: end || (shift ? null : undefined),
      requiredMinutes: flex ? Math.round(Number(required) * 60) : undefined,
      graceMinutes: flex ? 0 : Number(grace) || 0,
      overtimeAfterMinutes: ot ? Math.round(Number(ot) * 60) : 0,
      departmentId: deptId ? Number(deptId) : (shift ? null : undefined), breakMinutes: Number(brk) || 0, weeklyOffDays: off, isActive,
    };
    try {
      onSaved(shift ? await api<Shift>(`/shifts/${shift.id}`, { token, method: 'PATCH', body }) : await api<Shift>('/shifts', { token, body }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={shift ? 'Edit shift' : 'Add shift'} onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <Field label="Name *"><input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Morning" className={inputCls} /></Field>
          <Field label="Code"><input maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. M" className={inputCls} /></Field>
        </div>
        <div className="inline-flex w-fit rounded-md border p-0.5 text-sm" role="group" aria-label="Shift type">
          {(['FIXED', 'FLEXIBLE'] as ShiftType[]).map((t) => (
            <button type="button" key={t} onClick={() => setType(t)} className={`rounded px-3 py-1.5 ${type === t ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600'}`}>
              {t === 'FIXED' ? 'Fixed' : 'Flexible'}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={type === 'FIXED' ? 'Start time *' : 'Earliest start'}>
            <input type="time" required={type === 'FIXED'} value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} />
          </Field>
          <Field label={type === 'FIXED' ? 'End time *' : 'Latest end'} hint={type === 'FIXED' && start && end && end <= start ? 'Ends the next day (overnight).' : undefined}>
            <input type="time" required={type === 'FIXED'} value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} />
          </Field>
          {type === 'FLEXIBLE' && (
            <Field label="Working hours per day *">
              <input type="number" required min={0.5} max={24} step={0.25} value={required} onChange={(e) => setRequired(e.target.value)} className={inputCls} />
            </Field>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {type === 'FIXED' && (
            <Field label="Grace (minutes)" hint="Arriving within this is Grace, not Late.">
              <input type="number" min={0} max={240} value={grace} onChange={(e) => setGrace(e.target.value)} className={inputCls} />
            </Field>
          )}
          <Field label="Break (minutes)"><input type="number" min={0} max={480} value={brk} onChange={(e) => setBrk(e.target.value)} className={inputCls} /></Field>
          <Field label="Overtime counts after (hours)" hint="Leave empty to use the shift length.">
            <input type="number" min={0} max={8} step={0.25} value={ot} onChange={(e) => setOt(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <Field label="Department" hint="A department shift can only be given to people in that department.">
          <select value={deptId} onChange={(e) => setDeptId(e.target.value)} className={inputCls}>
            <option value="">General (all departments)</option>
            {deptRows.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <div className="text-sm font-medium">
          Weekly off days
          <div className="mt-1 flex flex-wrap gap-2">
            {DAYS.map((d, i) => (
              <label key={d} className={`cursor-pointer rounded-md border px-3 py-1.5 text-sm font-normal ${off.includes(i) ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-300'}`}>
                <input type="checkbox" className="sr-only" checked={off.includes(i)} onChange={(e) => setOff(e.target.checked ? [...off, i] : off.filter((x) => x !== i))} />
                {d}
              </label>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={isActive} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-brand-600" /> Active
        </label>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
