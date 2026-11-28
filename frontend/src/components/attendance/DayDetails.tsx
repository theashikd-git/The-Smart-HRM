'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { clockOn, dayLabel, DayDetail, mins, STATUS_LABEL, STATUS_TONE } from '@/lib/attendance';
import { Badge, btnPrimary, btnSecondary, errText, Modal, NoticeBar } from '@/components/ui';

const CORR_TONE = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red' } as const;

export function DayDetails({ token, employeeId, date, canCorrect, onCorrect, onClose }: {
  token: string; employeeId: number; date: string; canCorrect: boolean;
  onCorrect: (d: DayDetail) => void; onClose: () => void;
}) {
  const q = useQuery({ queryKey: ['attendance-day', employeeId, date], queryFn: () => api<DayDetail>(`/attendance/day/${employeeId}?date=${date}`, { token }) });
  const d = q.data;
  const r = d?.record;
  return (
    <Modal title={d ? `${d.employee.name} · ${dayLabel(date)}` : 'Attendance day'} onClose={onClose} wide>
      {q.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(q.error) }} />
      ) : !d ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-5 text-sm">
          {r ? (
            <div className="grid grid-cols-2 gap-3 rounded-md border bg-slate-50 p-4 sm:grid-cols-4">
              <Info label="Status"><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>{r.isManual && <span className="ml-1 text-xs text-slate-500">(corrected)</span>}</Info>
              <Info label="Shift">{r.shiftName ?? 'None'}{r.scheduledStart && r.scheduledEnd && <div className="text-xs text-slate-500">{clockOn(r.scheduledStart, date, d.timeZone)}–{clockOn(r.scheduledEnd, date, d.timeZone)}</div>}</Info>
              <Info label="Check-in / out">{r.checkIn || r.checkOut ? `${clockOn(r.checkIn, date, d.timeZone)} – ${clockOn(r.checkOut, date, d.timeZone)}` : '—'}{r.missingPunch && <div className="text-xs text-red-700">Missing punch</div>}</Info>
              <Info label="Worked">{mins(r.workMinutes)}</Info>
              <Info label="Late">{r.lateMinutes ? `${r.lateMinutes} min` : '—'}</Info>
              <Info label="Early out">{r.earlyOutMinutes ? `${r.earlyOutMinutes} min` : '—'}</Info>
              <Info label="Overtime">{mins(r.overtimeMinutes)}</Info>
              <Info label="Holiday">{r.holidayName ?? '—'}</Info>
              {r.note && <div className="col-span-full text-xs text-slate-600">Note: {r.note}</div>}
            </div>
          ) : (
            <p className="rounded-md border bg-slate-50 p-4 text-slate-600">No record for this day yet. Days are worked out after the shift ends.</p>
          )}

          <section>
            <h3 className="mb-2 font-semibold">Punches</h3>
            {d.punches.length === 0 ? (
              <p className="text-slate-500">No punches around this day.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {d.punches.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-3 py-2">
                    <span className="font-mono">{clockOn(p.punchTime, date, d.timeZone)}</span>
                    <span className="text-xs text-slate-500">{p.source === 'MANUAL' ? 'Manual' : p.device ?? 'Device'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {d.policyAbsences.length > 0 && (
            <section>
              <h3 className="mb-2 font-semibold">Policy absent</h3>
              <ul className="space-y-2">
                {d.policyAbsences.map((a) => (
                  <li key={a.id} className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-900">
                    {a.date === date ? 'This day is' : `Counted towards the absent day on ${dayLabel(a.date)}`}
                    {a.date === date ? ' a policy absent day' : ''} under {a.policy}: {a.kind === 'GRACE' ? 'grace arrivals' : 'late days'} on {a.arrivalDates.map((x) => dayLabel(x)).join(', ')}.
                  </li>
                ))}
              </ul>
            </section>
          )}

          {d.corrections.length > 0 && (
            <section>
              <h3 className="mb-2 font-semibold">Corrections</h3>
              <ul className="space-y-2">
                {d.corrections.map((c) => (
                  <li key={c.id} className="rounded-md border px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={CORR_TONE[c.status]}>{c.status.charAt(0) + c.status.slice(1).toLowerCase()}</Badge>
                      <span>{[c.checkIn && `In ${c.checkIn}`, c.checkOut && `Out ${c.checkOut}`, c.setStatus && `Status ${STATUS_LABEL[c.setStatus]}`].filter(Boolean).join(', ')}</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{c.reason} · by {c.requestedBy ?? 'unknown'}{c.decisionNote ? ` · HR: ${c.decisionNote}` : ''}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex justify-end gap-2">
            <button className={btnSecondary} onClick={onClose}>Close</button>
            {canCorrect && <button className={btnPrimary} onClick={() => onCorrect(d)}>Correct this day</button>}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 font-medium text-slate-800">{children}</div>
    </div>
  );
}
