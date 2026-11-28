'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { Department } from '@/lib/hr';
import { longDate, RosterRequest, shiftTimes } from '@/lib/roster';
import { Badge, btnDanger, btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Modal, Notice, NoticeBar, PageHeader } from '@/components/ui';

type Duty = RosterRequest['shift'];
const duty = (s: Duty, off: boolean) => (off ? 'Day off' : s ? `${s.name} (${shiftTimes(s)})` : 'Unknown shift');

export default function RosterApprovalsPage() {
  const { token } = useAuth();
  const qc = useQueryClient();
  const [departmentId, setDepartmentId] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState<RosterRequest[] | null>(null);
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }) });
  const q = useQuery({
    queryKey: ['roster-approvals', departmentId],
    queryFn: () => api<RosterRequest[]>(`/roster/approvals${departmentId ? `?departmentId=${departmentId}` : ''}`, { token }),
  });
  const rows = q.data ?? [];
  const chosen = rows.filter((r) => picked.includes(r.id));

  async function decide(list: RosterRequest[], approve: boolean, note?: string) {
    setBusy(true);
    try {
      const r = await api<{ message: string }>('/roster/approvals/decide', {
        token, body: { items: list.map((x) => ({ id: x.id, at: x.updatedAt })), approve, ...(note ? { note } : {}) },
      });
      setNotice({ ok: true, text: r.message });
      setPicked([]);
      setRejecting(null);
      await qc.invalidateQueries({ queryKey: ['roster-approvals'] });
      qc.invalidateQueries({ queryKey: ['roster'] });
    } catch (err) {
      setNotice({ ok: false, text: errText(err) });
    } finally {
      setBusy(false);
    }
  }

  const all = rows.length > 0 && picked.length === rows.length;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Roster Approvals"
        text="Past-date roster changes from Managers and Supervisors wait here. Approve to put them in effect; reject to keep the duty that was there before."
        actions={<Link href="/roster" className={btnSecondary}>Open roster</Link>}
      />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}
      <div className="rounded-lg border bg-white p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <Field label="Department" className="w-56">
            <select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPicked([]); }} className={inputCls}>
              <option value="">All departments</option>
              {(Array.isArray(depts.data) ? depts.data : []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          {chosen.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-slate-600">{chosen.length} selected</span>
              <button className={btnDanger} disabled={busy} onClick={() => setRejecting(chosen)}>Reject selected</button>
              <button className={btnPrimary} disabled={busy} onClick={() => decide(chosen, true)}>Approve selected</button>
            </div>
          )}
        </div>
        {q.isError ? <NoticeBar notice={{ ok: false, text: errText(q.error) }} />
          : q.isPending ? <p className="text-sm text-slate-500">Loading…</p>
          : !rows.length ? <EmptyState title="Nothing waiting" text="Past-date changes from Managers and Supervisors appear here." />
          : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="w-10 px-3 py-2.5"><input type="checkbox" aria-label="Select all" className="h-4 w-4 rounded border-slate-300" checked={all} onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])} /></th>
                    <th className="px-3 py-2.5 font-medium">Employee</th>
                    <th className="px-3 py-2.5 font-medium">Date</th>
                    <th className="px-3 py-2.5 font-medium">Request</th>
                    <th className="px-3 py-2.5 font-medium">Asked by</th>
                    <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className="px-3 py-2.5"><input type="checkbox" aria-label={`Select ${r.employee.name} ${r.date}`} className="h-4 w-4 rounded border-slate-300" checked={picked.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id))} /></td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{r.employee.name} <span className="font-mono text-xs text-slate-500">{r.employee.employeeId}</span></div>
                        <div className="text-xs text-slate-500">{r.employee.department?.name ?? '—'}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">{longDate(r.date)}</td>
                      <td className="px-3 py-2.5">
                        {r.kind === 'NEW' && <><Badge tone="green">New duty</Badge><div className="mt-1">{duty(r.shift, r.isOff)}</div></>}
                        {r.kind === 'CHANGE' && <><Badge tone="amber">Change</Badge><div className="mt-1"><span className="text-slate-500 line-through">{duty(r.prevShift, r.prevIsOff)}</span> → {duty(r.shift, r.isOff)}</div></>}
                        {r.kind === 'CLEAR' && <><Badge tone="red">Clear</Badge><div className="mt-1">Remove {duty(r.shift, r.isOff)}</div></>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div>{r.requestedBy ?? '—'}</div>
                        <div className="text-xs text-slate-500">{r.requestedAt ? new Date(r.requestedAt).toLocaleString() : ''}</div>
                        {r.reason && <div className="mt-1 max-w-[260px] text-xs text-slate-700">“{r.reason}”</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex justify-end gap-2">
                          <button className={btnPrimary} disabled={busy} onClick={() => decide([r], true)}>Approve</button>
                          <button className={btnDanger} disabled={busy} onClick={() => setRejecting([r])}>Reject</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
      {rejecting && <RejectForm count={rejecting.length} busy={busy} onClose={() => setRejecting(null)} onReject={(note) => decide(rejecting, false, note)} />}
    </div>
  );
}

function RejectForm({ count, busy, onClose, onReject }: { count: number; busy: boolean; onClose: () => void; onReject: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <Modal title={count === 1 ? 'Reject request' : `Reject ${count} requests`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onReject(note.trim()); }} className="grid gap-4">
        <p className="text-sm text-slate-700">The duty that was there before stays in place.</p>
        <Field label="Note"><input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Back</button>
          <button className={btnDanger} disabled={busy}>{busy ? 'Saving…' : 'Reject'}</button>
        </div>
      </form>
    </Modal>
  );
}
