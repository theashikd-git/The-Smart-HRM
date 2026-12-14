'use client';
import { ReactNode, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Department } from '@/lib/hr';
import { LeaveType } from '@/lib/leave';
import { localToday, mins } from '@/lib/attendance';
import {
  AttendanceReport, AttendanceReportRow, Col, downloadCsv, EmployeeReport, EmployeeReportRow, hours, LeaveReport, LeaveReportRow, LeaveStatus, pretty, ReportHeader,
} from '@/lib/reports';
import { btnSecondary, EmptyState, errText, Field, inputCls, NoticeBar, PageHeader, Tabs } from '@/components/ui';

type Tab = 'attendance' | 'leave' | 'employees';
const TITLES: Record<Tab, string> = { attendance: 'Attendance Summary', leave: 'Leave Report', employees: 'Employee Report' };
const monthStart = () => `${localToday().slice(0, 8)}01`;
const fmtDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });

const ATT_COLS: Col<AttendanceReportRow>[] = [
  { label: 'Employee ID', get: (r) => r.employee.user.employeeId },
  { label: 'Name', get: (r) => r.employee.user.name },
  { label: 'Department', get: (r) => r.employee.department?.name ?? '' },
  { label: 'Present', get: (r) => r.present, right: true },
  { label: 'Late', get: (r) => r.late, right: true },
  { label: 'Absent', get: (r) => r.absent, right: true },
  { label: 'Policy absent', get: (r) => r.policyAbsent, right: true },
  { label: 'On leave', get: (r) => r.onLeave, right: true },
  { label: 'Holiday', get: (r) => r.holiday, right: true },
  { label: 'Weekly off', get: (r) => r.weeklyOff, right: true },
  { label: 'Missing punch', get: (r) => r.missingPunch, right: true },
  { label: 'Worked (h)', get: (r) => hours(r.workMinutes), right: true },
  { label: 'Late (min)', get: (r) => r.lateMinutes, right: true },
  { label: 'Overtime (h)', get: (r) => hours(r.overtimeMinutes), right: true },
];

const LEAVE_COLS: Col<LeaveReportRow>[] = [
  { label: 'Employee ID', get: (r) => r.employee.user.employeeId },
  { label: 'Name', get: (r) => r.employee.user.name },
  { label: 'Department', get: (r) => r.employee.department?.name ?? '' },
  { label: 'Leave type', get: (r) => r.leaveType.name },
  { label: 'From', get: (r) => r.startDate },
  { label: 'To', get: (r) => r.endDate },
  { label: 'Days', get: (r) => r.days, right: true },
  { label: 'Status', get: (r) => pretty(r.status) },
  { label: 'Reason', get: (r) => r.reason },
];

const EMP_COLS: Col<EmployeeReportRow>[] = [
  { label: 'Employee ID', get: (r) => r.employeeId },
  { label: 'Name', get: (r) => r.name },
  { label: 'Department', get: (r) => r.department ?? '' },
  { label: 'Designation', get: (r) => r.designation ?? '' },
  { label: 'Role', get: (r) => pretty(r.role) },
  { label: 'Shift', get: (r) => r.shift ?? '' },
  { label: 'Type', get: (r) => pretty(r.employmentType) },
  { label: 'Hired', get: (r) => r.hiredDate },
  { label: 'Status', get: (r) => pretty(r.status) },
  { label: 'Resigned', get: (r) => r.resignedDate ?? '' },
  { label: 'Phone', get: (r) => r.phone ?? '' },
];

export default function ReportsPage() {
  const { token } = useAuth();
  const { can, ready } = usePermissions();
  const [tab, setTab] = useState<Tab>('attendance');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(localToday());
  const [departmentId, setDepartmentId] = useState('');
  const [q, setQ] = useState('');
  const [leaveStatus, setLeaveStatus] = useState<LeaveStatus | ''>('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [empStatus, setEmpStatus] = useState<'' | 'ACTIVE' | 'RESIGNED'>('ACTIVE');
  const [empPeriod, setEmpPeriod] = useState(false);

  const allowed = can('reports.view');
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }), enabled: allowed });
  const types = useQuery({ queryKey: ['leave-types'], queryFn: () => api<LeaveType[]>('/leave/types', { token }), enabled: allowed && tab === 'leave' });

  const datesOk = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to);
  const params = new URLSearchParams();
  if (tab !== 'employees' || empPeriod) { params.set('from', from); params.set('to', to); }
  if (departmentId) params.set('departmentId', departmentId);
  if (q.trim()) params.set('q', q.trim());
  if (tab === 'leave' && leaveStatus) params.set('status', leaveStatus);
  if (tab === 'leave' && leaveTypeId) params.set('leaveTypeId', leaveTypeId);
  if (tab === 'employees' && empStatus) params.set('status', empStatus);

  const report = useQuery({
    queryKey: ['reports', tab, params.toString()],
    queryFn: () => api<AttendanceReport | LeaveReport | EmployeeReport>(`/reports/${tab}?${params}`, { token }),
    enabled: allowed && (datesOk || (tab === 'employees' && !empPeriod)),
  });
  const data = report.data;
  const deptName = depts.data?.find((d) => String(d.id) === departmentId)?.name;
  const period = tab !== 'employees' || empPeriod ? `${fmtDate(from)} – ${fmtDate(to)}` : `As of ${fmtDate(localToday())}`;

  if (ready && !allowed) {
    return <EmptyState title="Reports are not available" text="Your role does not have permission to view reports. An Administrator can give it on Roles & Permissions." />;
  }

  function csv() {
    if (!data) return;
    const stamp = tab === 'employees' && !empPeriod ? localToday() : `${from}_to_${to}`;
    if (tab === 'attendance') {
      const t = (data as AttendanceReport).totals;
      downloadCsv(`attendance-summary-${stamp}.csv`, ATT_COLS, (data as AttendanceReport).rows, [
        ['', 'Total', '', t.present, t.late, t.absent, t.policyAbsent, t.onLeave, t.holiday, t.weeklyOff, t.missingPunch, hours(t.workMinutes), t.lateMinutes, hours(t.overtimeMinutes)],
      ]);
    }
    if (tab === 'leave') downloadCsv(`leave-report-${stamp}.csv`, LEAVE_COLS, (data as LeaveReport).rows);
    if (tab === 'employees') downloadCsv(`employee-report-${stamp}.csv`, EMP_COLS, (data as EmployeeReport).rows);
  }

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <PageHeader
          title="Reports"
          text="Hospital reports with CSV export and print. Each report only includes the employees you are allowed to see."
          actions={
            <>
              <button className={btnSecondary} onClick={csv} disabled={!data || !data.rows.length}>Export CSV</button>
              <button className={btnSecondary} onClick={() => window.print()} disabled={!data || !data.rows.length}>Print</button>
            </>
          }
        />
      </div>
      <div className="rounded-lg border bg-white print:border-0">
        <div className="px-3 print:hidden">
          <Tabs tabs={(Object.keys(TITLES) as Tab[]).map((id) => ({ id, label: TITLES[id] }))} value={tab} onChange={setTab} />
        </div>
        <div className="space-y-4 p-5 print:p-0">
          <div className="flex flex-wrap items-end gap-3 print:hidden">
            {tab === 'employees' && (
              <Field label="Period">
                <select className={inputCls} value={empPeriod ? 'range' : 'all'} onChange={(e) => setEmpPeriod(e.target.value === 'range')}>
                  <option value="all">Current staff list</option>
                  <option value="range">Joined / left in a period</option>
                </select>
              </Field>
            )}
            {(tab !== 'employees' || empPeriod) && (
              <>
                <Field label="From"><input type="date" className={inputCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
                <Field label="To"><input type="date" className={inputCls} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
              </>
            )}
            <Field label="Department">
              <select className={inputCls} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">All departments</option>
                {depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            {tab === 'leave' && (
              <>
                <Field label="Leave type">
                  <select className={inputCls} value={leaveTypeId} onChange={(e) => setLeaveTypeId(e.target.value)}>
                    <option value="">All types</option>
                    {types.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </Field>
                <Field label="Status">
                  <select className={inputCls} value={leaveStatus} onChange={(e) => setLeaveStatus(e.target.value as LeaveStatus | '')}>
                    <option value="">Any status</option>
                    {(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as LeaveStatus[]).map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
                  </select>
                </Field>
              </>
            )}
            {tab === 'employees' && (
              <Field label="Status">
                <select className={inputCls} value={empStatus} onChange={(e) => setEmpStatus(e.target.value as '' | 'ACTIVE' | 'RESIGNED')}>
                  <option value="ACTIVE">Active</option>
                  <option value="RESIGNED">Resigned</option>
                  <option value="">All</option>
                </select>
              </Field>
            )}
            <Field label="Search"><input className={inputCls} placeholder="Name or Employee ID" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
          </div>

          {report.isError && <div className="print:hidden"><NoticeBar notice={{ ok: false, text: errText(report.error) }} /></div>}
          {data?.truncated && (
            <NoticeBar notice={{ ok: false, text: `Only the first ${data.maxRows.toLocaleString()} rows are shown. Narrow the dates or department to see the rest.` }} />
          )}

          <Letterhead data={data} title={TITLES[tab]} sub={`${period}${deptName ? ` · ${deptName}` : ''}`} />

          {report.isPending && (datesOk || tab === 'employees') && <p className="text-sm text-slate-500">Loading…</p>}
          {data && tab === 'attendance' && <AttendanceView r={data as AttendanceReport} />}
          {data && tab === 'leave' && <LeaveView r={data as LeaveReport} />}
          {data && tab === 'employees' && <EmployeeView r={data as EmployeeReport} period={empPeriod} />}
        </div>
      </div>
    </div>
  );
}

function Letterhead({ data, title, sub }: { data?: ReportHeader; title: string; sub: string }) {
  const l = data?.letterhead;
  return (
    <div className="hidden border-b-2 border-slate-800 pb-2 print:block">
      <div className="text-lg font-bold">{l?.name ?? 'Hospital'}</div>
      {l && (l.address || l.phone || l.email) && <div className="text-xs">{[l.address, l.phone, l.email].filter(Boolean).join(' · ')}</div>}
      <div className="mt-1 flex justify-between text-sm">
        <span className="font-semibold">{title}</span>
        <span>{sub}</span>
      </div>
      {data && <div className="text-[10px] text-slate-600">Printed {new Date(data.generatedAt).toLocaleString('en-GB', { timeZone: data.timeZone })}</div>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-md border px-3 py-2 print:border-slate-400 print:px-2 print:py-1">
      <div className="text-xs text-slate-500 print:text-[9px]">{label}</div>
      <div className="text-lg font-semibold print:text-sm">{value}</div>
    </div>
  );
}

function Table<T>({ cols, rows, foot, minW = 900 }: { cols: Col<T>[]; rows: T[]; foot?: (string | number)[]; minW?: number }) {
  if (!rows.length) return <EmptyState title="Nothing to show" text="No records match these filters." />;
  const th = 'px-3 py-2.5 font-medium print:px-1 print:py-1';
  const td = 'px-3 py-2 print:px-1 print:py-0.5';
  return (
    <div className="overflow-x-auto rounded-md border print:overflow-visible print:rounded-none print:border-0">
      <table className="w-full text-left text-sm print:!min-w-0 print:text-[10px]" style={{ minWidth: minW }}>
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 print:bg-white print:text-[9px] print:text-slate-800">
          <tr className="print:border-b print:border-slate-800">
            {cols.map((c) => <th key={c.label} className={`${th} ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y print:divide-slate-300">
          {rows.map((r, i) => (
            <tr key={i} className="break-inside-avoid">
              {cols.map((c) => <td key={c.label} className={`${td} ${c.right ? 'text-right tabular-nums' : ''}`}>{c.get(r)}</td>)}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot className="border-t-2 bg-slate-50 font-semibold print:border-slate-800 print:bg-white">
            <tr>{foot.map((v, i) => <td key={i} className={`${td} ${cols[i]?.right ? 'text-right tabular-nums' : ''}`}>{v}</td>)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function AttendanceView({ r }: { r: AttendanceReport }) {
  const t = r.totals;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7 print:grid-cols-7 print:gap-1">
        <Stat label="Employees" value={r.rows.length} />
        <Stat label="Present days" value={t.present} />
        <Stat label="Late days" value={t.late} />
        <Stat label="Absent days" value={t.absent + t.policyAbsent} />
        <Stat label="Leave days" value={t.onLeave} />
        <Stat label="Worked" value={mins(t.workMinutes)} />
        <Stat label="Overtime" value={mins(t.overtimeMinutes)} />
      </div>
      <Table cols={ATT_COLS} rows={r.rows} minW={1100}
        foot={['', 'Total', '', t.present, t.late, t.absent, t.policyAbsent, t.onLeave, t.holiday, t.weeklyOff, t.missingPunch, hours(t.workMinutes), t.lateMinutes, hours(t.overtimeMinutes)]} />
      <p className="text-xs text-slate-500 print:text-[9px]">{r.days} days. Present includes late, grace, half day, short hours and holiday duty. Hours are decimal (7.50 = 7 h 30 min).</p>
    </>
  );
}

function LeaveView({ r }: { r: LeaveReport }) {
  return (
    <>
      {r.summary.length > 0 && (
        <div className="overflow-x-auto rounded-md border print:rounded-none print:border-slate-400">
          <table className="w-full text-left text-sm print:text-[10px]">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 print:bg-white print:text-[9px]">
              <tr>
                <th className="px-3 py-2 font-medium print:px-1">Leave type</th>
                <th className="px-3 py-2 text-right font-medium print:px-1">Requests</th>
                <th className="px-3 py-2 text-right font-medium print:px-1">Employees</th>
                <th className="px-3 py-2 text-right font-medium print:px-1">Approved days</th>
                <th className="px-3 py-2 text-right font-medium print:px-1">Pending days</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {r.summary.map((s) => (
                <tr key={s.leaveType}>
                  <td className="px-3 py-1.5 print:px-1">{s.leaveType}{s.isPaid ? '' : ' (unpaid)'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums print:px-1">{s.requests}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums print:px-1">{s.employees}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums print:px-1">{s.approvedDays}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums print:px-1">{s.pendingDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Table cols={LEAVE_COLS} rows={r.rows} />
      <p className="text-xs text-slate-500 print:text-[9px]">Requests that overlap the period; Days is the whole request, including days outside the period.</p>
    </>
  );
}

function EmployeeView({ r, period }: { r: EmployeeReport; period: boolean }) {
  return (
    <>
      {r.summary.length > 0 && (
        <div className="overflow-x-auto rounded-md border print:rounded-none print:border-slate-400">
          <table className="w-full text-left text-sm print:text-[10px]">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 print:bg-white print:text-[9px]">
              <tr>
                <th className="px-3 py-2 font-medium print:px-1">Department</th>
                <th className="px-3 py-2 text-right font-medium print:px-1">Active</th>
                <th className="px-3 py-2 text-right font-medium print:px-1">Resigned</th>
                {period && <th className="px-3 py-2 text-right font-medium print:px-1">Joined in period</th>}
                {period && <th className="px-3 py-2 text-right font-medium print:px-1">Left in period</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {r.summary.map((s) => (
                <tr key={s.department}>
                  <td className="px-3 py-1.5 print:px-1">{s.department}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums print:px-1">{s.active}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums print:px-1">{s.resigned}</td>
                  {period && <td className="px-3 py-1.5 text-right tabular-nums print:px-1">{s.joined}</td>}
                  {period && <td className="px-3 py-1.5 text-right tabular-nums print:px-1">{s.left}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Table cols={EMP_COLS} rows={r.rows} minW={1000} />
    </>
  );
}
