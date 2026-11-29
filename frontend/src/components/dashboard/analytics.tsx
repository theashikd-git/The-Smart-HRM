'use client';
import { Analytics, monthShort, pct, rate } from '@/lib/dashboard';
import { EMPLOYMENT_LABEL, EmploymentType } from '@/lib/hr';
import { BarList, Card, ColumnChart, COLORS, Empty, LineChart } from './widgets';

export function GrowthCard({ a, className = '' }: { a: Analytics; className?: string }) {
  const last = a.growth[a.growth.length - 1];
  const first = a.growth[0];
  const hired = a.growth.reduce((s, g) => s + g.hired, 0);
  const left = a.growth.reduce((s, g) => s + g.left, 0);
  return (
    <Card
      title="Employee growth"
      subtitle={`Last 12 months · ${hired} joined, ${left} left`}
      action={<span className={`font-semibold ${last.headcount >= first.headcount ? 'text-brand-700' : 'text-red-600'}`}>{last.headcount >= first.headcount ? '+' : ''}{last.headcount - first.headcount} net</span>}
      className={className}
    >
      <ColumnChart
        labels={a.growth.map((g) => monthShort(g.month))}
        series={[
          { name: 'Joined', color: COLORS.hired, values: a.growth.map((g) => g.hired) },
          { name: 'Left', color: COLORS.left, values: a.growth.map((g) => g.left) },
        ]}
        line={{ name: 'Headcount', color: '#334155', values: a.growth.map((g) => g.headcount) }}
      />
    </Card>
  );
}

export function HeadcountCard({ a }: { a: Analytics }) {
  return (
    <Card title="Headcount by designation" subtitle={`${a.byDesignation.reduce((s, d) => s + d.count, 0)} active employees`}>
      <BarList rows={a.byDesignation.map((d) => ({ name: d.name, value: d.count }))} empty="No active employees yet." />
      {a.byEmploymentType.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
          {a.byEmploymentType.map((t) => (
            <span key={t.name} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">
              {EMPLOYMENT_LABEL[t.name as EmploymentType] ?? t.name} <b className="tabular-nums">{t.count}</b>
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}

export function CoverageCard({ a }: { a: Analytics }) {
  const rows = a.coverage.shifts;
  return (
    <Card title="Today's coverage by shift" subtitle={`Scheduled staff who turned up · ${a.coverage.off} off duty`} bodyClass="overflow-x-auto">
      {rows.length === 0 ? <Empty>No one is scheduled today, or today has not been processed yet.</Empty> : (
        <table className="w-full min-w-[460px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="pb-2 font-medium">Shift</th>
              <th className="pb-2 text-right font-medium">Scheduled</th>
              <th className="pb-2 text-right font-medium">In</th>
              <th className="pb-2 text-right font-medium">Absent</th>
              <th className="pb-2 text-right font-medium">Leave</th>
              <th className="w-32 pb-2 pl-4 font-medium">Coverage</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((s) => {
              const need = s.scheduled - s.onLeave;
              const p = pct(s.present, need);
              return (
                <tr key={s.shift}>
                  <td className="py-2 font-medium text-slate-800">{s.shift}</td>
                  <td className="py-2 text-right tabular-nums">{s.scheduled}</td>
                  <td className="py-2 text-right tabular-nums text-brand-700">{s.present}{s.late ? <span className="ml-1 text-xs text-amber-600">({s.late} late)</span> : null}</td>
                  <td className="py-2 text-right tabular-nums text-red-600">{s.absent}</td>
                  <td className="py-2 text-right tabular-nums text-sky-600">{s.onLeave}</td>
                  <td className="py-2 pl-4">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full rounded-full ${p >= 85 ? 'bg-brand-500' : p >= 60 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${p}%` }} />
                      </div>
                      <span className="w-9 text-right text-xs tabular-nums">{need > 0 ? `${p}%` : '—'}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function MonthlyTrendCard({ a, className = '' }: { a: Analytics; className?: string }) {
  return (
    <Card title="Late and absence trend" subtitle="Share of duty days, last 6 months" className={className}>
      <LineChart
        labels={a.monthly.map((m) => monthShort(m.month))}
        series={[
          { name: 'Late %', color: COLORS.late, values: a.monthly.map((m) => Math.round(m.lateRate * 1000) / 10) },
          { name: 'Absent %', color: COLORS.absent, values: a.monthly.map((m) => Math.round(m.absentRate * 1000) / 10) },
        ]}
      />
    </Card>
  );
}

export function PunctualityCard({ a }: { a: Analytics }) {
  return (
    <Card title="Late and absence by department" subtitle="Last 30 days, worst first" bodyClass="max-h-80 overflow-y-auto p-0">
      {a.punctuality.length === 0 ? <Empty>No attendance in the last 30 days.</Empty> : (
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2 font-medium">Department</th>
              <th className="px-3 py-2 text-right font-medium">Late</th>
              <th className="px-3 py-2 text-right font-medium">Absent</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {a.punctuality.map((d) => (
              <tr key={d.name}>
                <td className="px-4 py-2 font-medium text-slate-800">{d.name}</td>
                <td className="px-3 py-2 text-right tabular-nums"><span className={d.lateRate > 0.15 ? 'text-amber-600' : ''}>{rate(d.lateRate)}</span> <span className="text-xs text-slate-400">({d.late})</span></td>
                <td className="px-3 py-2 text-right tabular-nums"><span className={d.absentRate > 0.1 ? 'text-red-600' : ''}>{rate(d.absentRate)}</span> <span className="text-xs text-slate-400">({d.absent})</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function LeaveUseCard({ a }: { a: Analytics }) {
  const total = a.leaveByType.reduce((s, t) => s + t.days, 0);
  return (
    <Card title={`Leave used in ${a.leaveYear}`} subtitle={`${total} approved days · by department`}>
      <BarList
        rows={a.leaveByDepartment.map((d) => ({ name: d.name, value: d.approvedDays, hint: `${d.perEmployee}/person${d.pending ? ` · ${d.pending} pending` : ''}` }))}
        color={COLORS.onLeave}
        empty="No leave taken this year yet."
      />
      {a.leaveByType.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
          {a.leaveByType.map((t) => (
            <span key={t.name} className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs text-sky-800">{t.name} <b className="tabular-nums">{t.days}</b></span>
          ))}
        </div>
      )}
    </Card>
  );
}
