'use client';
import { FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, Role } from '@/lib/api';
import { BLOOD_GROUPS, Department, Designation, Employee, EMPLOYMENT_LABEL, EmploymentType, LEAVE_CATEGORY_LABEL, LeaveCategory, Shift, shiftLabel } from '@/lib/hr';
import { btnPrimary, btnSecondary, Field, inputCls, NoticeBar, Tabs } from '@/components/ui';

type Tab = 'private' | 'device' | 'attendance' | 'payroll';
const TABS: { id: Tab; label: string }[] = [
  { id: 'private', label: 'Private Information' },
  { id: 'device', label: 'Device Access Settings' },
  { id: 'attendance', label: 'Attendance Settings' },
  { id: 'payroll', label: 'Payroll Settings' },
];
const ROLES: { id: Role; label: string }[] = [
  { id: 'EMPLOYEE', label: 'Employee' },
  { id: 'SUPERVISOR', label: 'Supervisor' },
  { id: 'MANAGER', label: 'Manager' },
  { id: 'DIRECTOR', label: 'Director' },
];

type FormState = Record<string, string | boolean>;

function initial(e?: Employee, nextId?: string, presetRole?: Role): FormState {
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  return {
    name: s(e?.name), employeeId: e?.employeeId ?? nextId ?? '', role: e?.role ?? presetRole ?? 'EMPLOYEE',
    departmentId: s(e?.departmentId), designationId: s(e?.designationId), shiftId: s(e?.shiftId), reportsToId: s(e?.reportsToId),
    gender: s(e?.gender), dateOfBirth: s(e?.dateOfBirth).slice(0, 10), bloodGroup: s(e?.bloodGroup), maritalStatus: s(e?.maritalStatus),
    nationalId: s(e?.nationalId), phone: s(e?.phone), personalEmail: s(e?.personalEmail), address: s(e?.address),
    emergencyContactName: s(e?.emergencyContactName), emergencyContactPhone: s(e?.emergencyContactPhone),
    hiredDate: e ? s(e.hiredDate).slice(0, 10) : new Date().toISOString().slice(0, 10),
    deviceUserId: s(e?.deviceUserId), rfidCard: s(e?.rfidCard), policyExempt: e?.policyExempt ?? false,
    policyExemptUntil: s(e?.policyExemptUntil).slice(0, 10), policyExemptReason: s(e?.policyExemptReason),
    employmentType: e?.employmentType ?? 'FULL_TIME', leaveCategory: e?.leaveCategory ?? 'PERMANENT',
    trialEndDate: s(e?.trialEndDate).slice(0, 10), salary: s(e?.salary),
  };
}

/** Add / edit form with the four tabs from the plan. */
export function EmployeeForm({
  token, employee, nextId, presetRole, onSaved, onCancel,
}: {
  token: string;
  employee?: Employee;
  nextId?: string;
  /** Role to start with, e.g. from Users > Add user. */
  presetRole?: Role;
  onSaved: (result: { employee: Employee; temporaryPassword?: string }) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<FormState>(() => initial(employee, nextId, presetRole));
  const [tab, setTab] = useState<Tab>('private');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }) });
  const desigs = useQuery({ queryKey: ['designations'], queryFn: () => api<Designation[]>('/designations', { token }) });
  const shifts = useQuery({ queryKey: ['shifts'], queryFn: () => api<Shift[]>('/shifts', { token }) });
  const people = useQuery({ queryKey: ['employees', 'all-active'], queryFn: () => api<Employee[]>('/employees?status=ACTIVE', { token }) });

  const set = (k: string) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const dept = (depts.data ?? []).find((d) => String(d.id) === f.departmentId);
  // designations come from the chosen department's list
  const activeDesig = new Set((desigs.data ?? []).filter((d) => d.isActive).map((d) => d.id));
  const desigOptions = (dept ? dept.designations : (desigs.data ?? []))
    .filter((d) => activeDesig.has(d.id) || String(d.id) === f.designationId)
    .map((d) => ({ id: d.id, name: d.name }));
  // keep a designation the employee already holds even if it was unlinked later
  if (employee?.designation && String(employee.designation.id) === f.designationId && !desigOptions.some((d) => d.id === employee.designation!.id)) {
    desigOptions.push(employee.designation);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!f.name || !f.hiredDate) {
      setTab('private');
      setError('Name and hired date are required.');
      return;
    }
    const num = (v: string | boolean) => (v === '' ? (employee ? null : undefined) : Number(v));
    const str = (v: string | boolean) => (v === '' ? (employee ? null : undefined) : (v as string));
    const body: Record<string, unknown> = {
      name: f.name,
      // HR/Admin access for a linked employee is managed on the Users screen
      role: ROLES.some((r) => r.id === f.role) ? f.role : undefined,
      departmentId: num(f.departmentId), designationId: num(f.designationId), shiftId: num(f.shiftId), reportsToId: num(f.reportsToId),
      gender: str(f.gender), dateOfBirth: str(f.dateOfBirth), bloodGroup: str(f.bloodGroup), maritalStatus: str(f.maritalStatus),
      nationalId: str(f.nationalId), phone: str(f.phone), personalEmail: str(f.personalEmail), address: str(f.address),
      emergencyContactName: str(f.emergencyContactName), emergencyContactPhone: str(f.emergencyContactPhone), hiredDate: f.hiredDate,
      deviceUserId: f.deviceUserId === '' ? undefined : f.deviceUserId, rfidCard: str(f.rfidCard), policyExempt: f.policyExempt,
      policyExemptUntil: f.policyExempt ? str(f.policyExemptUntil) : undefined, policyExemptReason: f.policyExempt ? str(f.policyExemptReason) : undefined,
      employmentType: f.employmentType, leaveCategory: f.leaveCategory,
      trialEndDate: f.leaveCategory === 'TRIAL' || f.leaveCategory === 'PROVISION' ? str(f.trialEndDate) : employee ? null : undefined,
      salary: num(f.salary),
    };
    if (!employee && f.employeeId) body.employeeId = f.employeeId;
    setBusy(true);
    try {
      if (employee) {
        const saved = await api<Employee>(`/employees/${employee.id}`, { token, method: 'PATCH', body });
        onSaved({ employee: saved });
      } else {
        onSaved(await api<{ employee: Employee; temporaryPassword: string }>('/employees', { token, body }));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  const sel = (k: string, opts: { v: string; l: string }[], empty = '— None —') => (
    <select value={f[k] as string} onChange={set(k)} className={inputCls}>
      <option value="">{empty}</option>
      {opts.map((o) => (
        <option key={o.v} value={o.v}>{o.l}</option>
      ))}
    </select>
  );

  return (
    <form onSubmit={submit} className="rounded-lg border bg-white">
      <div className="grid gap-4 border-b p-5 sm:grid-cols-3">
        <Field label="Full name *">
          <input required maxLength={100} value={f.name as string} onChange={set('name')} className={inputCls} />
        </Field>
        <Field label="Employee ID" hint={employee ? 'Used to sign in. Cannot be changed.' : 'Numbers only. Filled with the next free number.'}>
          <input
            value={f.employeeId as string}
            onChange={set('employeeId')}
            disabled={!!employee}
            inputMode="numeric"
            pattern="[0-9]{1,9}"
            title="Numbers only, e.g. 005"
            className={`${inputCls} font-mono`}
          />
        </Field>
        <Field label="Employee role" hint={ROLES.some((r) => r.id === f.role) ? 'Decides which portal they see.' : 'Has HR/Admin access. Change it on the Users screen.'}>
          <select value={f.role as string} onChange={set('role')} disabled={!ROLES.some((r) => r.id === f.role)} className={inputCls}>
            {!ROLES.some((r) => r.id === f.role) && <option value={f.role as string}>{f.role as string}</option>}
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="px-3">
        <Tabs tabs={TABS} value={tab} onChange={setTab} />
      </div>

      <div className="p-5">
        {tab === 'private' && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Department">
              <select
                value={f.departmentId as string}
                onChange={(e) => setF((p) => ({ ...p, departmentId: e.target.value, designationId: '' }))}
                className={inputCls}
              >
                <option value="">— None —</option>
                {(depts.data ?? []).filter((d) => d.isActive || String(d.id) === f.departmentId).map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Designation" hint={dept && dept.designations.length === 0 ? 'This department has no designations yet (Organization).' : undefined}>
              {sel('designationId', desigOptions.map((d) => ({ v: String(d.id), l: d.name })))}
            </Field>
            <Field label="Reporting superior">
              {sel('reportsToId', (people.data ?? []).filter((p) => p.id !== employee?.id).map((p) => ({ v: String(p.id), l: `${p.name} (${p.employeeId})` })))}
            </Field>
            <Field label="Hired date *">
              <input type="date" required value={f.hiredDate as string} onChange={set('hiredDate')} className={inputCls} />
            </Field>
            <Field label="Gender">{sel('gender', [{ v: 'MALE', l: 'Male' }, { v: 'FEMALE', l: 'Female' }, { v: 'OTHER', l: 'Other' }])}</Field>
            <Field label="Date of birth">
              <input type="date" value={f.dateOfBirth as string} onChange={set('dateOfBirth')} className={inputCls} />
            </Field>
            <Field label="Blood group">{sel('bloodGroup', BLOOD_GROUPS.map((b) => ({ v: b, l: b })))}</Field>
            <Field label="Marital status">
              {sel('maritalStatus', [{ v: 'SINGLE', l: 'Single' }, { v: 'MARRIED', l: 'Married' }, { v: 'DIVORCED', l: 'Divorced' }, { v: 'WIDOWED', l: 'Widowed' }])}
            </Field>
            <Field label="National ID">
              <input maxLength={30} value={f.nationalId as string} onChange={set('nationalId')} className={inputCls} />
            </Field>
            <Field label="Phone">
              <input maxLength={30} inputMode="tel" value={f.phone as string} onChange={set('phone')} className={inputCls} />
            </Field>
            <Field label="Personal email">
              <input type="email" maxLength={150} value={f.personalEmail as string} onChange={set('personalEmail')} className={inputCls} />
            </Field>
            <Field label="Address" className="sm:col-span-2 lg:col-span-3">
              <textarea rows={2} maxLength={300} value={f.address as string} onChange={set('address')} className={inputCls} />
            </Field>
            <Field label="Emergency contact name">
              <input maxLength={100} value={f.emergencyContactName as string} onChange={set('emergencyContactName')} className={inputCls} />
            </Field>
            <Field label="Emergency contact phone">
              <input maxLength={30} inputMode="tel" value={f.emergencyContactPhone as string} onChange={set('emergencyContactPhone')} className={inputCls} />
            </Field>
          </div>
        )}

        {tab === 'device' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Device user ID" hint="The ID stored on the fingerprint device. Leave empty to use the Employee ID.">
              <input inputMode="numeric" pattern="[0-9]{1,9}" title="Numbers only" value={f.deviceUserId as string} onChange={set('deviceUserId')} placeholder={(f.employeeId as string) || 'Same as Employee ID'} className={`${inputCls} font-mono`} />
            </Field>
            <Field label="RFID card number" hint="Optional. Numbers only.">
              <input inputMode="numeric" pattern="[0-9]{1,10}" title="Numbers only" value={f.rfidCard as string} onChange={set('rfidCard')} className={`${inputCls} font-mono`} />
            </Field>
            <p className="text-sm text-slate-600 sm:col-span-2">
              Active employees are sent to every active device automatically when they are added or their device details change. Enroll the fingerprint or face on the terminal itself.
            </p>
          </div>
        )}

        {tab === 'attendance' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Shift" hint={shifts.data && shifts.data.length === 0 ? 'No shifts yet. Create one under Shifts.' : undefined}>
              {sel('shiftId', (shifts.data ?? [])
                .filter((s) => (s.isActive && (!s.departmentId || String(s.departmentId) === f.departmentId)) || String(s.id) === f.shiftId)
                .map((s) => ({ v: String(s.id), l: shiftLabel(s) })))}
            </Field>
            <label className="flex items-start gap-2 pt-7 text-sm font-medium">
              <input
                type="checkbox"
                checked={!!f.policyExempt}
                onChange={(e) => setF((p) => ({ ...p, policyExempt: e.target.checked }))}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              <span>
                Exempt from attendance policies
                <span className="block text-xs font-normal text-slate-500">Still shows Grace/Late, but never gets policy absent days.</span>
              </span>
            </label>
            {f.policyExempt && (
              <>
                <Field label="Exempt until" hint="Leave empty for no end date.">
                  <input type="date" value={f.policyExemptUntil as string} onChange={set('policyExemptUntil')} className={inputCls} />
                </Field>
                <Field label="Reason">
                  <input maxLength={300} value={f.policyExemptReason as string} onChange={set('policyExemptReason')} className={inputCls} />
                </Field>
              </>
            )}
          </div>
        )}

        {tab === 'payroll' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Employment type">
              <select value={f.employmentType as string} onChange={set('employmentType')} className={inputCls}>
                {(Object.keys(EMPLOYMENT_LABEL) as EmploymentType[]).map((k) => (
                  <option key={k} value={k}>{EMPLOYMENT_LABEL[k]}</option>
                ))}
              </select>
            </Field>
            <Field label="Leave category" hint="Decides which leave types and how many days they get.">
              <select value={f.leaveCategory as string} onChange={set('leaveCategory')} className={inputCls}>
                {(Object.keys(LEAVE_CATEGORY_LABEL) as LeaveCategory[]).map((k) => (
                  <option key={k} value={k}>{LEAVE_CATEGORY_LABEL[k]}</option>
                ))}
              </select>
            </Field>
            {(f.leaveCategory === 'TRIAL' || f.leaveCategory === 'PROVISION') && (
              <Field label={f.leaveCategory === 'TRIAL' ? 'Trial ends on' : 'Probation ends on'} hint="Set per hire.">
                <input type="date" value={f.trialEndDate as string} onChange={set('trialEndDate')} className={inputCls} />
              </Field>
            )}
            <Field label="Salary" hint="Stored for records only; there is no payroll calculation.">
              <input type="number" min={0} step="0.01" value={f.salary as string} onChange={set('salary')} className={inputCls} />
            </Field>
          </div>
        )}

        {error && (
          <div className="mt-5">
            <NoticeBar notice={{ ok: false, text: error }} />
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t px-5 py-4">
        <button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button>
        <button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : employee ? 'Save changes' : 'Add employee'}</button>
      </div>
    </form>
  );
}
