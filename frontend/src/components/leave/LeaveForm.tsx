'use client';
import { FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Employee } from '@/lib/hr';
import { Balances, DayPart, LeaveRequest } from '@/lib/leave';
import { btnPrimary, btnSecondary, errText, Field, inputCls, Modal, NoticeBar } from '@/components/ui';

/** Request leave for yourself, or (onBehalf) for someone you may file for. */
export function LeaveForm({ token, onBehalf, selfUserId, onClose, onSaved }: {
  token: string; onBehalf: boolean; selfUserId: number; onClose: () => void; onSaved: (r: LeaveRequest) => void;
}) {
  const people = useQuery({ queryKey: ['employees', 'all-active'], queryFn: () => api<Employee[]>('/employees?status=ACTIVE', { token }), enabled: onBehalf });
  const [employeeId, setEmployeeId] = useState('');
  const balances = useQuery({
    queryKey: ['leave-balances', onBehalf ? employeeId : 'me'],
    queryFn: () => api<Balances>(`/leave/balances${onBehalf ? `?employeeId=${employeeId}` : ''}`, { token }),
    enabled: !onBehalf || !!employeeId,
  });
  const [typeId, setTypeId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [part, setPart] = useState<DayPart>('FULL');
  const [overtimeDate, setOvertimeDate] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const types = (balances.data?.types ?? []).filter((t) => t.eligible);
  const bal = types.find((t) => String(t.leaveType.id) === typeId);
  const single = !end || end === start;
  const options = (Array.isArray(people.data) ? people.data : []).filter((p) => p.userId !== selfUserId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(await api<LeaveRequest>('/leave/requests', {
        token,
        body: {
          employeeId: onBehalf ? Number(employeeId) : undefined, leaveTypeId: Number(typeId), startDate: start, endDate: end || start,
          dayPart: single ? part : 'FULL', reason, overtimeDate: bal?.leaveType.kind === 'COMPENSATORY' ? overtimeDate : undefined,
        },
      }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={onBehalf ? 'Leave on behalf' : 'Request leave'} onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4">
        {onBehalf && (
          <Field label="Employee *">
            <select required value={employeeId} onChange={(e) => { setEmployeeId(e.target.value); setTypeId(''); }} className={inputCls}>
              <option value="">Choose…</option>
              {options.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.employeeId}){p.department ? ` · ${p.department.name}` : ''}</option>)}
            </select>
          </Field>
        )}
        {balances.isError && <NoticeBar notice={{ ok: false, text: errText(balances.error) }} />}
        <Field label="Leave type *" hint={bal ? (bal.available === null ? 'No balance needed.' : `${bal.available} day(s) available this service year.`) : undefined}>
          <select required value={typeId} onChange={(e) => setTypeId(e.target.value)} className={inputCls} disabled={onBehalf && !employeeId}>
            <option value="">Choose…</option>
            {types.map((t) => (
              <option key={t.leaveType.id} value={t.leaveType.id}>
                {t.leaveType.name}{t.available !== null ? ` (${t.available} left)` : ''}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="From *"><input type="date" required value={start} onChange={(e) => { setStart(e.target.value); if (end && end < e.target.value) setEnd(e.target.value); }} className={inputCls} /></Field>
          <Field label="To" hint="Leave empty for one day."><input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} /></Field>
          {single && bal?.leaveType.allowHalfDay && (
            <Field label="Day">
              <select value={part} onChange={(e) => setPart(e.target.value as DayPart)} className={inputCls}>
                <option value="FULL">Full day</option>
                <option value="FIRST_HALF">First half</option>
                <option value="SECOND_HALF">Second half</option>
              </select>
            </Field>
          )}
        </div>
        {bal?.leaveType.kind === 'COMPENSATORY' && (
          <Field label="Overtime day it is for *" hint="A holiday duty day, or a day with at least 4 hours of overtime.">
            <input type="date" required value={overtimeDate} onChange={(e) => setOvertimeDate(e.target.value)} className={inputCls} />
          </Field>
        )}
        {bal?.leaveType.kind === 'MATERNITY' && (
          <p className="text-sm text-slate-600">Maternity leave needs 2 years of service and is at most 112 calendar days. Hand the medical document to HR.</p>
        )}
        <p className="-mt-1 text-xs text-slate-500">Weekly off days and holidays inside the dates are not counted.</p>
        <Field label="Reason *"><textarea required maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
        </div>
      </form>
    </Modal>
  );
}
