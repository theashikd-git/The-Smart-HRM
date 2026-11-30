'use client';
import Link from 'next/link';
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { clock } from '@/lib/attendance';
import { STATUS_LABEL, STATUS_TONE, AttendanceStatus } from '@/lib/attendance';
import { Badge } from '@/components/ui';
import { ago, humanize, LeaveItem, Overview, pct, shortDay } from '@/lib/dashboard';

/** Series colours used by every dashboard chart. */
export const COLORS = { present: '#10b981', late: '#f59e0b', absent: '#ef4444', onLeave: '#0ea5e9', off: '#94a3b8', brand: '#059669', hired: '#10b981', left: '#ef4444' };

// ------------------------------------------------------------------ layout

export function Card({ title, subtitle, action, children, className = '', bodyClass = 'p-4' }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={`flex min-w-0 flex-col rounded-lg border bg-white ${className}`}>
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-slate-800">{title}</h3>
          {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0 text-xs">{action}</div>}
      </header>
      <div className={`min-h-0 flex-1 ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="font-medium text-brand-700 hover:underline">{children}</Link>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-slate-500">{children}</p>;
}

export function Loading() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
      {Array.from({ length: 8 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-lg border bg-white" />)}
    </div>
  );
}

export function Greeting({ hello, name, today, sub, actions }: { hello: string; name: string; today: string; sub?: string; actions?: ReactNode }) {
  const date = new Date(`${today}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold text-slate-900">{hello}, {name}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{date}{sub ? ` · ${sub}` : ''}</p>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function QuickAction({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-brand-500 hover:text-brand-700">
      {children}
    </Link>
  );
}

// ------------------------------------------------------------------- tiles

type Tone = 'slate' | 'green' | 'red' | 'amber' | 'sky';
const TILE_TONE: Record<Tone, string> = {
  slate: 'text-slate-900',
  green: 'text-brand-700',
  red: 'text-red-600',
  amber: 'text-amber-600',
  sky: 'text-sky-600',
};
const BAR_TONE: Record<Tone, string> = { slate: 'bg-slate-400', green: 'bg-brand-500', red: 'bg-red-500', amber: 'bg-amber-500', sky: 'bg-sky-500' };

export function StatTile({ label, value, hint, tone = 'slate', share, href }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; share?: number; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${TILE_TONE[tone]}`}>{value}</p>
      {share !== undefined && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full rounded-full ${BAR_TONE[tone]}`} style={{ width: `${Math.min(100, share)}%` }} />
        </div>
      )}
      {hint && <p className="mt-1.5 truncate text-xs text-slate-500">{hint}</p>}
    </>
  );
  const cls = 'block min-w-0 rounded-lg border bg-white p-4';
  return href ? <Link href={href} className={`${cls} hover:border-brand-500`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Total / present / absent / late / on leave tiles from an overview. */
export function TodayTiles({ o, extra }: { o: Overview; extra?: ReactNode }) {
  const t = o.totals;
  const onDuty = t.employees - t.off - t.onLeave;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <StatTile label={o.scope === 'team' ? 'Team size' : 'Employees'} value={t.employees} hint={`${Math.max(0, onDuty)} on duty today`} href="/employees" />
      <StatTile label="Present" value={t.present} tone="green" share={pct(t.present, onDuty)} hint={`${pct(t.present, onDuty)}% of those on duty`} />
      <StatTile label="Late" value={t.late} tone="amber" share={pct(t.late, onDuty)} hint={o.late.length > t.late ? `+${o.late.length - t.late} within grace` : "Beyond grace time"} />
      <StatTile label="Absent" value={t.absent} tone="red" share={pct(t.absent, onDuty)} hint={t.notMarked ? `${t.notMarked} not processed yet` : 'All days processed'} />
      <StatTile label="On leave" value={t.onLeave || o.onLeaveToday.length} tone="sky" hint={`${t.off} off duty / holiday`} />
      {extra}
    </div>
  );
}

// ------------------------------------------------------------------ charts

/** Multi-series line chart in plain SVG; scales to its container. */
export function LineChart({ labels, series, height = 200 }: { labels: string[]; series: { name: string; color: string; values: number[] }[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth();
  const H = height, L = 32, R = 24, T = 12, B = 26;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const step = Math.max(1, Math.ceil(max / 4));
  const top = step * 4;
  const x = (i: number) => L + (labels.length <= 1 ? 0 : (i * (W - L - R)) / (labels.length - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  return (
    <div>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className="block w-full" role="img" aria-label={series.map((s) => s.name).join(', ')} onMouseLeave={() => setHover(null)}>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={y(k * step)} y2={y(k * step)} stroke="#e2e8f0" strokeDasharray={k ? '3 3' : undefined} />
            <text x={L - 6} y={y(k * step) + 4} textAnchor="end" className="fill-slate-400 text-[12px]">{k * step}</text>
          </g>
        ))}
        {labels.map((l, i) => (
          <text key={l + i} x={x(i)} y={H - 8} textAnchor="middle" className="fill-slate-500 text-[12px]">{l}</text>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="#cbd5e1" />}
        {series.map((s) => (
          <g key={s.name}>
            <polyline fill="none" stroke={s.color} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
            {s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 4 : 2.5} fill="#fff" stroke={s.color} strokeWidth={2} />)}
          </g>
        ))}
        {labels.map((_, i) => (
          <rect key={i} x={x(i) - (W - L - R) / Math.max(2, labels.length) / 2} y={T} width={(W - L - R) / Math.max(2, labels.length)} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.name}
            {hover !== null && <b className="tabular-nums text-slate-900">{s.values[hover]}</b>}
          </span>
        ))}
        {hover !== null && <span className="text-slate-400">· {labels[hover]}</span>}
      </div>
    </div>
  );
}

/** Grouped columns (e.g. hired vs left per month) with an optional line on top (headcount). */
export function ColumnChart({ labels, series, line, height = 200 }: { labels: string[]; series: { name: string; color: string; values: number[] }[]; line?: { name: string; color: string; values: number[] }; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth();
  const H = height, L = 32, R = line ? 36 : 12, T = 12, B = 26;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const lmax = line ? Math.max(1, ...line.values) : 1;
  const step = Math.max(1, Math.ceil(max / 4));
  const top = step * 4;
  const lstep = Math.max(1, Math.ceil(lmax / 4));
  const band = (W - L - R) / labels.length;
  const bw = Math.min(18, (band * 0.7) / series.length);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const ly = (v: number) => T + (H - T - B) * (1 - v / (lstep * 4));
  const cx = (i: number) => L + band * i + band / 2;
  return (
    <div>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className="block w-full" role="img" aria-label={[...series, ...(line ? [line] : [])].map((s) => s.name).join(', ')} onMouseLeave={() => setHover(null)}>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={y(k * step)} y2={y(k * step)} stroke="#e2e8f0" strokeDasharray={k ? '3 3' : undefined} />
            <text x={L - 6} y={y(k * step) + 4} textAnchor="end" className="fill-slate-400 text-[12px]">{k * step}</text>
            {line && <text x={W - R + 6} y={ly(k * lstep) + 4} className="fill-slate-400 text-[12px]">{k * lstep}</text>}
          </g>
        ))}
        {labels.map((l, i) => (
          <g key={l + i} onMouseEnter={() => setHover(i)}>
            <rect x={L + band * i} y={T} width={band} height={H - T - B} fill={hover === i ? '#f8fafc' : 'transparent'} />
            {series.map((s, k) => {
              const v = s.values[i];
              const bx = cx(i) - (bw * series.length) / 2 + k * bw;
              return <rect key={s.name} x={bx} y={y(v)} width={bw - 2} height={Math.max(0, H - B - y(v))} rx={2} fill={s.color} />;
            })}
            <text x={cx(i)} y={H - 8} textAnchor="middle" className="fill-slate-500 text-[12px]">{l}</text>
          </g>
        ))}
        {line && (
          <g pointerEvents="none">
            <polyline fill="none" stroke={line.color} strokeWidth={2} points={line.values.map((v, i) => `${cx(i)},${ly(v)}`).join(' ')} />
            {line.values.map((v, i) => <circle key={i} cx={cx(i)} cy={ly(v)} r={2.5} fill="#fff" stroke={line.color} strokeWidth={2} />)}
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        {[...series, ...(line ? [line] : [])].map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
            {s.name}
            {hover !== null && <b className="tabular-nums text-slate-900">{s.values[hover]}</b>}
          </span>
        ))}
        {hover !== null && <span className="text-slate-400">· {labels[hover]}</span>}
      </div>
    </div>
  );
}

/** Ranked horizontal bars. */
export function BarList({ rows, color = COLORS.brand, format = (v: number) => String(v), limit = 8, empty = 'Nothing to show yet.' }: { rows: { name: string; value: number; hint?: string }[]; color?: string; format?: (v: number) => string; limit?: number; empty?: string }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <Empty>{empty}</Empty>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  const shown = all ? rows : rows.slice(0, limit);
  return (
    <div className="space-y-2.5">
      {shown.map((r) => (
        <div key={r.name} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate text-slate-700" title={r.name}>{r.name}</span>
            <span className="shrink-0 tabular-nums font-medium text-slate-900">{format(r.value)}{r.hint && <span className="ml-1 text-xs font-normal text-slate-500">{r.hint}</span>}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          </div>
        </div>
      ))}
      {rows.length > limit && (
        <button type="button" onClick={() => setAll(!all)} className="text-xs font-medium text-brand-700 hover:underline">
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}

/** One bar split into parts (present / late / absent / leave / off). */
export function StackBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
        {total > 0 && parts.map((p) => p.value > 0 && <div key={p.label} title={`${p.label}: ${p.value}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
        {parts.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
            {p.label} <b className="tabular-nums text-slate-900">{p.value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- lists

export function StatusBadge({ status }: { status: AttendanceStatus | null }) {
  if (!status) return <Badge>Not processed</Badge>;
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

export function PersonCell({ name, employeeId, sub }: { name: string; employeeId: string; sub?: string | null }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-medium text-slate-800">{name}</p>
      <p className="truncate text-xs text-slate-500">{employeeId}{sub ? ` · ${sub}` : ''}</p>
    </div>
  );
}

export function LateList({ o, wide }: { o: Overview; wide: boolean }) {
  return (
    <Card title="Late today" subtitle="Late and grace arrivals, latest first" action={<Badge tone="amber">{o.late.length}</Badge>} bodyClass="max-h-72 overflow-y-auto">
      {o.late.length === 0 ? <Empty>Everyone on duty arrived on time.</Empty> : (
        <ul className="divide-y">
          {o.late.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <PersonCell name={r.name} employeeId={r.employeeId} sub={wide ? r.department : r.shift} />
              <div className="shrink-0 text-right">
                <p className="tabular-nums text-slate-800">{clock(r.checkIn, o.timeZone)}</p>
                <p className={`text-xs ${r.status === 'LATE' ? 'text-red-600' : 'text-amber-600'}`}>{r.status === 'LATE' ? `${r.lateMinutes} min late` : 'within grace'}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const leaveRange = (l: LeaveItem) => (l.startDate === l.endDate ? shortDay(l.startDate) : `${shortDay(l.startDate)} – ${shortDay(l.endDate)}`);

export function LeaveList({ title, subtitle, rows, wide, empty }: { title: string; subtitle?: string; rows: LeaveItem[]; wide: boolean; empty: string }) {
  return (
    <Card title={title} subtitle={subtitle} action={<Badge tone="slate">{rows.length}</Badge>} bodyClass="max-h-72 overflow-y-auto">
      {rows.length === 0 ? <Empty>{empty}</Empty> : (
        <ul className="divide-y">
          {rows.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <PersonCell name={l.name} employeeId={l.employeeId} sub={wide ? l.department : l.designation} />
              <div className="shrink-0 text-right">
                <p className="text-slate-800">{l.leaveType}</p>
                <p className="text-xs text-slate-500">{leaveRange(l)}{l.dayPart !== 'FULL' ? ' (half)' : ''}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function TrendCard({ o, className = '' }: { o: Overview; className?: string }) {
  return (
    <Card title="Attendance, last 7 days" subtitle={o.scope === 'team' ? 'Your team' : 'Whole hospital'} className={className}>
      <LineChart
        labels={o.trend.map((d) => shortDay(d.date))}
        series={[
          { name: 'Present', color: COLORS.present, values: o.trend.map((d) => d.present) },
          { name: 'Late', color: COLORS.late, values: o.trend.map((d) => d.late) },
          { name: 'Absent', color: COLORS.absent, values: o.trend.map((d) => d.absent) },
          { name: 'On leave', color: COLORS.onLeave, values: o.trend.map((d) => d.onLeave) },
        ]}
      />
    </Card>
  );
}

export function TodaySplit({ o }: { o: Overview }) {
  const t = o.totals;
  const onTime = t.present - t.late;
  return (
    <Card title="Today's split" subtitle={`${t.employees} ${o.scope === 'team' ? 'in your team' : 'employees'}`}>
      <StackBar parts={[
        { label: 'On time', value: Math.max(0, onTime), color: COLORS.present },
        { label: 'Late', value: t.late, color: COLORS.late },
        { label: 'Absent', value: t.absent, color: COLORS.absent },
        { label: 'On leave', value: t.onLeave, color: COLORS.onLeave },
        { label: 'Off / holiday', value: t.off, color: COLORS.off },
      ]} />
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        {[
          ['Present rate', pct(t.present, t.employees - t.off - t.onLeave)],
          ['Late rate', pct(t.late, t.present)],
          ['Absent rate', pct(t.absent, t.employees - t.off - t.onLeave)],
          ['Not processed', null],
        ].map(([k, v]) => (
          <div key={k as string} className="rounded-md bg-slate-50 px-3 py-2">
            <dt className="text-xs text-slate-500">{k}</dt>
            <dd className="font-semibold tabular-nums text-slate-900">{v === null ? t.notMarked : `${v}%`}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function DepartmentTable({ o }: { o: Overview }) {
  return (
    <Card title="Departments today" subtitle="Present against employees on the roll" bodyClass="overflow-x-auto">
      {o.departments.length === 0 ? <Empty>No departments yet.</Empty> : (
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2 font-medium">Department</th>
              <th className="px-3 py-2 text-right font-medium">Staff</th>
              <th className="px-3 py-2 text-right font-medium">Present</th>
              <th className="px-3 py-2 text-right font-medium">Late</th>
              <th className="px-3 py-2 text-right font-medium">Absent</th>
              <th className="px-3 py-2 text-right font-medium">Leave</th>
              <th className="w-40 px-4 py-2 font-medium">Present %</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {o.departments.map((d) => {
              const duty = d.employees - d.off - d.onLeave;
              const p = pct(d.present, duty);
              return (
                <tr key={d.name}>
                  <td className="px-4 py-2 font-medium text-slate-800">{d.name}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{d.employees}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-brand-700">{d.present}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-amber-600">{d.late}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-red-600">{d.absent}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-sky-600">{d.onLeave}</td>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full rounded-full ${p >= 85 ? 'bg-brand-500' : p >= 60 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${p}%` }} />
                      </div>
                      <span className="w-9 text-right text-xs tabular-nums text-slate-600">{duty > 0 ? `${p}%` : '—'}</span>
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

export function PendingCard({ o, readOnly }: { o: Overview; readOnly?: boolean }) {
  const p = o.pending;
  const rows: { label: string; n: number; href: string; hint: string }[] = [
    { label: 'Leave requests', n: p.leave, href: '/leave', hint: readOnly ? 'waiting hospital-wide' : 'waiting for you' },
    { label: 'Attendance corrections', n: p.corrections, href: '/attendance', hint: p.canDecide ? 'to approve' : 'sent to HR' },
    { label: 'Roster changes', n: p.roster, href: p.canDecide ? '/roster/approvals' : '/roster', hint: p.canDecide ? 'to approve' : 'waiting for HR' },
  ];
  return (
    <Card title={readOnly ? 'Waiting for decisions' : 'Pending approvals'} bodyClass="p-0">
      <ul className="divide-y">
        {rows.map((r) => {
          const inner = (
            <>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-slate-800">{r.label}</span>
                <span className="block text-xs text-slate-500">{r.hint}</span>
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold tabular-nums ${r.n ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>{r.n}</span>
            </>
          );
          return (
            <li key={r.label}>
              {readOnly ? <div className="flex items-center justify-between gap-3 px-4 py-3">{inner}</div> : <Link href={r.href} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">{inner}</Link>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function PunchFeed({ o, className = '' }: { o: Overview; className?: string }) {
  return (
    <Card title="Latest punches" subtitle="From the fingerprint devices" className={className} bodyClass="max-h-80 overflow-y-auto">
      {o.punches.length === 0 ? <Empty>No punches yet.</Empty> : (
        <ul className="divide-y">
          {o.punches.map((p) => {
            const d = new Date(p.time).toLocaleDateString('en-CA', { timeZone: o.timeZone });
            return (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <PersonCell name={p.name} employeeId={p.employeeId} sub={p.device} />
                <div className="shrink-0 text-right">
                  <p className="tabular-nums text-slate-800">{clock(p.time, o.timeZone)}</p>
                  <p className="text-xs text-slate-500">{d === o.today ? 'today' : shortDay(d)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function DevicesCard({ o }: { o: Overview }) {
  const list = o.devices ?? [];
  const online = list.filter((d) => d.status === 'ONLINE').length;
  return (
    <Card title="Fingerprint devices" subtitle={`${online} of ${list.length} online`} action={<CardLink href="/devices">Open</CardLink>} bodyClass="p-0">
      {list.length === 0 ? <Empty>No devices added yet.</Empty> : (
        <ul className="divide-y">
          {list.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="flex items-center gap-2 truncate font-medium text-slate-800">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${d.status === 'ONLINE' ? 'bg-brand-500' : d.status === 'OFFLINE' ? 'bg-red-500' : 'bg-slate-300'}`} />
                  {d.name}
                </p>
                <p className="truncate text-xs text-slate-500">{d.location ?? '—'}{!d.isActive ? ' · paused' : ''}</p>
              </div>
              <div className="shrink-0 text-right text-xs text-slate-500">
                <p>{d.lastSyncAt ? `synced ${ago(d.lastSyncAt)}` : 'never synced'}</p>
                {d.status === 'OFFLINE' && d.lastError && <p className="max-w-[12rem] truncate text-red-600" title={d.lastError}>{d.lastError}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ActivityCard({ o }: { o: Overview }) {
  const rows = o.recentActivity ?? [];
  return (
    <Card title="Recent activity" subtitle="From the audit log" bodyClass="p-0">
      {rows.length === 0 ? <Empty>No activity yet.</Empty> : (
        <ul className="divide-y">
          {rows.map((a) => (
            <li key={a.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="truncate text-slate-800">{humanize(a.action)}</p>
                <p className="truncate text-xs text-slate-500">{a.by}{a.entity ? ` · ${a.entity}` : ''}</p>
              </div>
              <span className="shrink-0 text-xs text-slate-500">{ago(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Tracks an element's width so charts redraw at their real size instead of stretching. */
function useWidth(): [(el: SVGSVGElement | null) => void, number] {
  const [w, setW] = useState(640);
  const obs = useRef<ResizeObserver | null>(null);
  useEffect(() => () => obs.current?.disconnect(), []);
  const ref = useCallback((el: SVGSVGElement | null) => {
    obs.current?.disconnect();
    if (!el) return;
    const now = el.getBoundingClientRect().width;
    if (now) setW(Math.max(240, Math.round(now)));
    obs.current = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    obs.current.observe(el);
  }, []);
  return [ref, w];
}
