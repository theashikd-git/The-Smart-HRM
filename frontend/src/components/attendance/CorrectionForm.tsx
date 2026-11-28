'use client';
import { FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Employee } from '@/lib/hr';
import { Correction, localToday, STATUS_LABEL, STATUSES, AttendanceStatus } from '@/lib/attendance';
import { btnPrimary, btnSecondary, errText, Field, inputCls, Modal, NoticeBar } from '@/components/ui';

/** Add missing punches or set a day's status. HR/Admin: applied at once. Manager/Supervisor: sent to HR. */
export function CorrectionForm({
  token, isStaff, selfUserId, employee, date, onClose, onSaved,
}: {
  token: string; isStaff: boolean; selfUserId: number;
  employee?: { id: number; name: string; employeeId: string }; date?: string;
  onClose: () => void; onSaved: (c: Correction) => void;
}) {
  const people = useQuery({
    queryKey: ['employees', 'all-active'],
    queryFn: () => api<Employee[]>('/employees?status=ACTIVE', { token }),
    enabled: !employee,
  });
  const [employeeId, setEmployeeId] = useState(employee ? String(employee.id) : '');
  const [day, setDay] = useState(date ?? localToday());
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [setStatus, setSetStatus] = useState<AttendanceStatus | ''>('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const options = (Array.isArray(people.data) ? people.data : []).filter((p) => isStaff || p.userId !== selfUserId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!checkIn && !checkOut && !setStatus) return setError('Give a check-in time, a check-out time, or a status.');
    setBusy(true);
    setError('');
    try {
      onSaved(await api<Correction>('/attendance/corrections', {
        token,
        body: { employeeId: Number(employeeId), date: day, checkIn: checkIn || undefined, checkOut: checkOut || undefined, setStatus: setStatus || undefined, reason },
      }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Correct attendance" onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4">
        {!isStaff && <p className="text-sm text-slate-600">Your correction goes to HR for approval. The day changes once HR approves it.</p>}
        <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
          {employee ? (
            <Field label="Employee"><input disabled value={`${employee.name} (${employee.employeeId})`} className={inputCls} /></Field>
          ) : (
            <Field label="Employee *">
              <select required value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={inputCls}>
                <option value="">Choose…</option>
                {options.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.employeeId}){p.department ? ` · ${p.department.name}` : ''}</option>)}
              </select>
            </Field>
          )}
          <Field label="Date *"><input type="date" required max={localToday()} value={day} onChange={(e) => setDay(e.target.value)} className={inputCls} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Check-in"><input type="time" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={inputCls} /></Field>
          <Field label="Check-out" hint={checkIn && checkOut && checkOut <= checkIn ? 'Next day (night duty).' : undefined}>
            <input type="time" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Or set status">
            <select value={setStatus} onChange={(e) => setSetStatus(e.target.value as AttendanceStatus | '')} className={inputCls}>
              <option value="">Keep calculated</option>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
        </div>
        <p className="-mt-2 text-xs text-slate-500">
          Times are added as manual punches and the day is worked out again. A status you set stays fixed, even when attendance is recalculated.
        </p>
        <Field label="Reason *"><input required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Device was offline" className={inputCls} /></Field>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : isStaff ? 'Apply correction' : 'Send to HR'}</button>
        </div>
      </form>
    </Modal>
  );
}
