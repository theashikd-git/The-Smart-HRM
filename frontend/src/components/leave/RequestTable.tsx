'use client';
import { FormEvent, Fragment, useState } from 'react';
import { api } from '@/lib/api';
import { ACTION_LABEL, days, leaveDates, LeaveRequest, STATUS_TONE, statusLabel } from '@/lib/leave';
import { Badge, btnDanger, btnPrimary, btnSecondary, errText, Field, inputCls, Modal, NoticeBar } from '@/components/ui';

type Action = 'approve' | 'reject' | 'request-cancel' | 'cancel';
const TITLE: Record<Action, string> = { approve: 'Approve', reject: 'Reject', 'request-cancel': 'Cancel leave', cancel: 'Cancel leave' };

export function RequestTable({ token, rows, showEmployee, mine, canCancel, onDone }: {
  token: string; rows: LeaveRequest[]; showEmployee: boolean; mine?: boolean; canCancel?: boolean;
  onDone: (msg: string) => void;
}) {
  const [act, setAct] = useState<{ r: LeaveRequest; a: Action } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            {showEmployee && <th className="px-3 py-2.5 font-medium">Employee</th>}
            <th className="px-3 py-2.5 font-medium">Leave</th>
            <th className="px-3 py-2.5 font-medium">Dates</th>
            <th className="px-3 py-2.5 font-medium">Status</th>
            <th className="px-3 py-2.5 font-medium">Approval</th>
            <th className="px-3 py-2.5 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <Fragment key={r.id}>
              <tr className="align-top">
                {showEmployee && (
                  <td className="px-3 py-2.5">
                    <div className="font-medium">{r.employee.user.name} <span className="font-mono text-xs text-slate-500">{r.employee.user.employeeId}</span></div>
                    <div className="text-xs text-slate-500">{r.employee.department?.name ?? '—'}</div>
                  </td>
                )}
                <td className="px-3 py-2.5">
                  <div className="font-medium">{r.leaveType.name}</div>
                  <div className="max-w-[220px] truncate text-xs text-slate-500" title={r.reason}>{r.reason}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="whitespace-nowrap">{leaveDates(r)}</div>
                  <div className="text-xs text-slate-500">{days(r.days)}{r.overtimeDate ? ` · for overtime on ${r.overtimeDate}` : ''}</div>
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={STATUS_TONE[r.status]}>{statusLabel(r.status)}</Badge>
                  {r.cancelRequested && <div className="mt-1"><Badge tone="amber">Cancel asked</Badge></div>}
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <ol className="space-y-0.5">
                    {r.chain.map((s) => {
                      const done = r.status === 'APPROVED' || (r.status === 'PENDING' && s.level < r.currentLevel);
                      const now = r.status === 'PENDING' && s.level === r.currentLevel;
                      return (
                        <li key={s.level} className={done ? 'text-brand-700' : now ? 'font-medium text-amber-800' : 'text-slate-500'}>
                          {done ? '✓' : now ? '•' : '○'} {s.name ?? 'Unknown'}
                        </li>
                      );
                    })}
                  </ol>
                  <button className="mt-1 text-brand-700 hover:underline" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Hide history' : 'History'}</button>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap justify-end gap-2">
                    {r.canDecide && <button className={btnPrimary} onClick={() => setAct({ r, a: 'approve' })}>{r.cancelRequested ? 'Approve cancel' : 'Approve'}</button>}
                    {r.canDecide && <button className={btnDanger} onClick={() => setAct({ r, a: 'reject' })}>{r.cancelRequested ? 'Refuse cancel' : 'Reject'}</button>}
                    {mine && r.status === 'PENDING' && <button className={btnSecondary} onClick={() => setAct({ r, a: 'request-cancel' })}>Withdraw</button>}
                    {mine && r.status === 'APPROVED' && !r.cancelRequested && <button className={btnSecondary} onClick={() => setAct({ r, a: 'request-cancel' })}>Ask to cancel</button>}
                    {canCancel && !mine && (r.status === 'PENDING' || r.status === 'APPROVED') && <button className={btnSecondary} onClick={() => setAct({ r, a: 'cancel' })}>Cancel</button>}
                  </div>
                </td>
              </tr>
              {open === r.id && (
                <tr className="bg-slate-50">
                  <td colSpan={showEmployee ? 6 : 5} className="px-3 py-2 text-xs text-slate-600">
                    {r.actions.map((a) => (
                      <div key={a.id}>
                        {new Date(a.createdAt).toLocaleString()} · {ACTION_LABEL[a.action] ?? a.action}{a.level ? ` (step ${a.level})` : ''} by {a.by ?? 'unknown'}{a.note ? `: ${a.note}` : ''}
                      </div>
                    ))}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {act && <ActionForm token={token} r={act.r} a={act.a} onClose={() => setAct(null)} onDone={(m) => { setAct(null); onDone(m); }} />}
    </div>
  );
}

function ActionForm({ token, r, a, onClose, onDone }: { token: string; r: LeaveRequest; a: Action; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const needs = a === 'reject' || (a === 'request-cancel' && r.status === 'APPROVED') || (a === 'cancel' && r.status === 'APPROVED');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<LeaveRequest>(`/leave/requests/${r.id}/${a}`, { token, body: { note: note || undefined } });
      onDone(
        a === 'approve' ? (res.status === 'APPROVED' ? 'Leave approved.' : res.status === 'CANCELLED' ? 'Cancellation approved.' : 'Approved; sent to the next approver.')
        : a === 'reject' ? (r.cancelRequested ? 'Cancellation refused; the leave stays.' : 'Leave rejected.')
        : res.status === 'CANCELLED' ? 'Leave cancelled.' : 'Cancellation sent for approval. The leave stays until it is approved.',
      );
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }
  const title = a === 'request-cancel' && r.status === 'PENDING' ? 'Withdraw request' : TITLE[a];
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <p className="text-sm text-slate-700">{r.employee.user.name}: {r.leaveType.name}, {leaveDates(r)} ({days(r.days)})</p>
        {r.cancelRequested && r.cancelReason && <p className="text-sm text-slate-600">Reason to cancel: {r.cancelReason}</p>}
        <Field label={needs ? 'Reason *' : 'Note'}><input required={needs} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Back</button>
          <button className={a === 'approve' ? btnPrimary : btnDanger} disabled={busy}>{busy ? 'Saving…' : title}</button>
        </div>
      </form>
    </Modal>
  );
}
