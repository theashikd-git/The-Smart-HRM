'use client';
import { clock, mins } from '@/lib/attendance';
import { MyDashboard, shortDay } from '@/lib/dashboard';
import { STATUS_TONE as LEAVE_TONE, statusLabel } from '@/lib/leave';
import { Badge } from '@/components/ui';
import { Card, CardLink, COLORS, Empty, StatTile, StatusBadge } from './widgets';

const range = (a: string, b: string) => (a === b ? shortDay(a) : `${shortDay(a)} – ${shortDay(b)}`);
const fullDay = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const longDay = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function TodayCard({ m }: { m: MyDashboard }) {
  const a = m.todayAttendance;
  const duty = m.week?.[0];
  return (
    <Card title="My day" subtitle={a?.shiftName ?? duty?.shift?.name ?? (duty?.off ? 'Day off' : m.profile?.defaultShift ?? 'No shift')} action={<StatusBadge status={a?.status ?? null} />}>
      <dl className="grid grid-cols-3 gap-3 text-sm">
        <div className="rounded-md bg-slate-50 px-3 py-2">
          <dt className="text-xs text-slate-500">Check in</dt>
          <dd className="text-lg font-semibold tabular-nums text-slate-900">{clock(a?.checkIn ?? null, m.timeZone)}</dd>
        </div>
        <div className="rounded-md bg-slate-50 px-3 py-2">
          <dt className="text-xs text-slate-500">Check out</dt>
          <dd className="text-lg font-semibold tabular-nums text-slate-900">{clock(a?.checkOut ?? null, m.timeZone)}</dd>
        </div>
        <div className="rounded-md bg-slate-50 px-3 py-2">
          <dt className="text-xs text-slate-500">Worked</dt>
          <dd className="text-lg font-semibold tabular-nums text-slate-900">{mins(a?.workMinutes ?? 0)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-slate-500">
        {a?.scheduledStart ? `Scheduled ${clock(a.scheduledStart, m.timeZone)} – ${clock(a.scheduledEnd, m.timeZone)}. ` : ''}
        {a?.lateMinutes ? <span className="text-red-600">{a.lateMinutes} min late. </span> : null}
        Punch on the fingerprint device to check in and out.
      </p>
    </Card>
  );
}

export function MonthTiles({ m }: { m: MyDashboard }) {
  const t = m.month;
  if (!t) return null;
  const label = new Date(`${m.today}T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' });
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <StatTile label={`Present in ${label}`} value={t.present} tone="green" hint={`${t.off} days off / holiday`} href="/attendance" />
      <StatTile label="Late" value={t.late} tone="amber" hint={t.lateMinutes ? `${t.lateMinutes} min in total · ${t.grace} in grace` : `${t.grace} within grace`} href="/attendance" />
      <StatTile label="Absent" value={t.absent} tone="red" hint={`${t.onLeave} on leave`} href="/attendance" />
      <StatTile label="Overtime" value={mins(t.overtimeMinutes)} tone="sky" hint={`${mins(t.workMinutes)} worked`} />
    </div>
  );
}

export function WeekStrip({ m }: { m: MyDashboard }) {
  return (
    <Card title="My next 7 days" subtitle="From the duty roster, or your usual shift" action={<CardLink href="/roster">Calendar</CardLink>}>
      <ol className="grid grid-cols-7 gap-1.5">
        {(m.week ?? []).map((d, i) => (
          <li key={d.date} className={`rounded-md border px-1 py-2 text-center ${i === 0 ? 'border-brand-500 bg-brand-50' : d.off ? 'bg-slate-50' : 'bg-white'}`}>
            <p className="text-[11px] font-medium uppercase text-slate-500">{new Date(`${d.date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</p>
            <p className="text-sm font-semibold text-slate-900">{Number(d.date.slice(8))}</p>
            <p className={`mt-1 truncate text-[11px] ${d.off ? 'text-slate-400' : 'text-brand-700'}`} title={d.shift ? `${d.shift.name} ${d.shift.startTime ?? ''}–${d.shift.endTime ?? ''}` : 'Off'}>
              {d.off ? 'Off' : d.shift ? d.shift.startTime ?? d.shift.name : '—'}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function BalancesCard({ m }: { m: MyDashboard }) {
  const rows = m.balances ?? [];
  return (
    <Card title="Leave balance" subtitle={m.balancePeriod ? `Service year ${fullDay(m.balancePeriod.start)} – ${fullDay(m.balancePeriod.end)}` : undefined} action={<CardLink href="/leave">Request leave</CardLink>}>
      {rows.length === 0 ? <Empty>No leave types apply to you yet.</Empty> : (
        <ul className="space-y-3">
          {rows.map((b) => {
            const total = b.entitled + b.carried;
            return (
              <li key={b.leaveType.id} className="text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-slate-700">{b.leaveType.name}</span>
                  <span className="shrink-0 tabular-nums">
                    {b.available === null ? <span className="text-slate-500">{b.used} used</span> : <><b className="text-slate-900">{b.available}</b><span className="text-slate-500"> of {total} left</span></>}
                  </span>
                </div>
                {b.available !== null && total > 0 && (
                  <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div style={{ width: `${(b.used / total) * 100}%`, background: COLORS.onLeave }} title={`${b.used} used`} />
                    <div style={{ width: `${(b.pending / total) * 100}%`, background: COLORS.late }} title={`${b.pending} waiting`} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function RequestsCard({ m }: { m: MyDashboard }) {
  const rows = m.requests ?? [];
  return (
    <Card title="My recent requests" action={<CardLink href="/leave">All</CardLink>} bodyClass="p-0">
      {rows.length === 0 ? <Empty>You have not asked for leave yet.</Empty> : (
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-800">{r.leaveType}</p>
                <p className="text-xs text-slate-500">{range(r.startDate, r.endDate)} · {r.days} day{r.days === 1 ? '' : 's'}</p>
              </div>
              <Badge tone={r.cancelRequested ? 'amber' : LEAVE_TONE[r.status]}>{r.cancelRequested ? 'Cancel asked' : statusLabel(r.status)}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function HolidaysCard({ m }: { m: MyDashboard }) {
  return (
    <Card title="Upcoming holidays" action={<CardLink href="/holidays">All</CardLink>} bodyClass="p-0">
      {m.upcomingHolidays.length === 0 ? <Empty>No holidays added yet.</Empty> : (
        <ul className="divide-y">
          {m.upcomingHolidays.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="truncate font-medium text-slate-800">{h.name}</span>
              <span className="shrink-0 text-xs text-slate-500">{h.startDate === h.endDate ? longDay(h.startDate) : `${longDay(h.startDate)} – ${longDay(h.endDate)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
