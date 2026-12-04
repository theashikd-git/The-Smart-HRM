'use client';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Department, Employee } from '@/lib/hr';
import {
  AttendanceList, AttendanceRow, AttendanceStatus, clockOn, Correction, CorrectionStatus, dayLabel, DayDetail, localToday, mins, Monthly,
  PolicyAbsence, STATUS_LABEL, STATUS_TONE, STATUSES,
} from '@/lib/attendance';
import { PoliciesTab } from '@/components/attendance/PoliciesTab';
import { CorrectionForm } from '@/components/attendance/CorrectionForm';
import { DayDetails } from '@/components/attendance/DayDetails';
import { Badge, btnDanger, btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Modal, Notice, NoticeBar, PageHeader, Tabs } from '@/components/ui';

type Tab = 'report' | 'monthly' | 'late' | 'absent' | 'overtime' | 'corrections' | 'policies';
type View = 'all' | 'late' | 'absent' | 'overtime' | 'missing' | 'early';

const monthStart = () => `${localToday().slice(0, 8)}01`;

export default function AttendancePage() {
  const { token, user } = useAuth();
  const role = user?.role;
  const isStaff = role === 'HR' || role === 'ADMIN';
  const { can } = usePermissions();
  const canRequest = can('attendance.corrections');
  const isSelf = role === 'EMPLOYEE';
  const [tab, setTab] = useState<Tab>('report');
  const [notice, setNotice] = useState<Notice>(null);
  const [recalc, setRecalc] = useState(false);
  const [correct, setCorrect] = useState<{ employee?: DayDetail['employee']; date?: string } | null>(null);
  const qc = useQueryClient();

  const tabs: { id: Tab; label: string }[] = [
    { id: 'report', label: 'Attendance Report' },
    { id: 'monthly', label: 'Monthly Attendance' },
    { id: 'late', label: 'Late' },
    { id: 'absent', label: 'Absent' },
    { id: 'overtime', label: 'Overtime' },
  ];
  if (canRequest) tabs.push({ id: 'corrections', label: 'Corrections' });
  if (can('attendancePolicies.view')) tabs.push({ id: 'policies', label: 'Policies' });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['attendance'] });
    qc.invalidateQueries({ queryKey: ['attendance-monthly'] });
    qc.invalidateQueries({ queryKey: ['attendance-day'] });
    qc.invalidateQueries({ queryKey: ['corrections'] });
  };

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <PageHeader
          title={isSelf ? 'My Attendance' : 'Attendance'}
          text="Worked out from device punches and shift rules. Grace is on time within the shift's grace minutes; after that it is Late."
          actions={
            <>
              {canRequest && <button className={btnSecondary} onClick={() => setCorrect({})}>+ Correction</button>}
              {can('attendance.recalculate') && <button className={btnSecondary} onClick={() => setRecalc(true)}>Recalculate</button>}
            </>
          }
        />
      </div>
      {notice && <div className="print:hidden"><NoticeBar notice={notice} onClose={() => setNotice(null)} /></div>}
      <div className="rounded-lg border bg-white print:border-0">
        <div className="px-3 print:hidden"><Tabs tabs={tabs} value={tab} onChange={(t) => { setTab(t); setNotice(null); }} /></div>
        <div className="p-5 print:p-0">
          {tab === 'report' && <DailyList token={token!} view="all" isSelf={isSelf} canCorrect={canRequest} onCorrect={setCorrect} printable />}
          {tab === 'late' && <DailyList token={token!} view="late" isSelf={isSelf} canCorrect={canRequest} onCorrect={setCorrect} />}
          {tab === 'absent' && <DailyList token={token!} view="absent" isSelf={isSelf} canCorrect={canRequest} onCorrect={setCorrect} />}
          {tab === 'overtime' && <DailyList token={token!} view="overtime" isSelf={isSelf} canCorrect={canRequest} onCorrect={setCorrect} />}
          {tab === 'monthly' && <MonthlyView token={token!} isSelf={isSelf} />}
          {tab === 'corrections' && <Corrections token={token!} isStaff={can('attendance.approve')} onNotice={setNotice} onChanged={refresh} />}
          {tab === 'policies' && <PoliciesTab token={token!} canManage={can('attendancePolicies.manage')} onNotice={setNotice} />}
        </div>
      </div>

      {recalc && (
        <RecalcForm token={token!} onClose={() => setRecalc(false)} onDone={(m) => { setRecalc(false); setNotice({ ok: true, text: m }); refresh(); }} />
      )}
      {correct && (
        <CorrectionForm
          token={token!} isStaff={isStaff} selfUserId={user!.id} employee={correct.employee} date={correct.date}
          onClose={() => setCorrect(null)}
          onSaved={(c) => { setCorrect(null); setNotice({ ok: true, text: c.message ?? 'Correction saved.' }); refresh(); }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------- daily lists

function DailyList({ token, view, isSelf, canCorrect, onCorrect, printable }: {
  token: string; view: View; isSelf: boolean; canCorrect: boolean; printable?: boolean;
  onCorrect: (x: { employee: DayDetail['employee']; date: string }) => void;
}) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(localToday());
  const [departmentId, setDepartmentId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<AttendanceStatus | 'MISSING' | 'EARLY' | ''>('');
  const [open, setOpen] = useState<{ employeeId: number; date: string } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfMsg, setPdfMsg] = useState<Notice>(null);
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }), enabled: !isSelf });
  // the Employee filter on the Attendance Report (people the user may see, in the chosen department)
  const people = useQuery({
    queryKey: ['employees', 'attendance-filter', departmentId],
    queryFn: () => api<Employee[]>(`/employees?status=ALL${departmentId ? `&departmentId=${departmentId}` : ''}`, { token }),
    enabled: !isSelf && !!printable,
  });
  const peopleList = (Array.isArray(people.data) ? people.data : []).slice().sort((a, b) => a.user.name.localeCompare(b.user.name));
  const picked = peopleList.find((p) => String(p.id) === employeeId);

  const effView: View = status === 'MISSING' ? 'missing' : status === 'EARLY' ? 'early' : view;
  const params = new URLSearchParams({ from, to, view: effView });
  if (departmentId) params.set('departmentId', departmentId);
  if (employeeId) params.set('employeeId', employeeId);
  if (q.trim()) params.set('q', q.trim());
  if (status && status !== 'MISSING' && status !== 'EARLY') params.set('status', status);
  const list = useQuery({
    queryKey: ['attendance', params.toString()],
    queryFn: () => api<AttendanceList>(`/attendance?${params}`, { token }),
    enabled: !!from && !!to && from <= to,
  });
  const data = list.data;
  const rows = data?.rows ?? [];
  const policyRows = data?.policyAbsences ?? [];
  type Item = { kind: 'day'; r: AttendanceRow } | { kind: 'policy'; a: PolicyAbsence };
  const items: Item[] = [
    ...rows.map((r) => ({ kind: 'day' as const, r })),
    ...policyRows.map((a) => ({ kind: 'policy' as const, a })),
  ].sort((x, y) => {
    const dx = x.kind === 'day' ? x.r.date : x.a.date, dy = y.kind === 'day' ? y.r.date : y.a.date;
    if (dx !== dy) return dx < dy ? 1 : -1;
    const ex = x.kind === 'day' ? x.r.employee.user.employeeId : x.a.employee.user.employeeId;
    const ey = y.kind === 'day' ? y.r.employee.user.employeeId : y.a.employee.user.employeeId;
    return ex === ey ? (x.kind === 'policy' ? 1 : -1) : ex < ey ? -1 : 1;
  });
  const tz = data?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const deptName = (Array.isArray(depts.data) ? depts.data : []).find((d) => String(d.id) === departmentId)?.name;
  const sum = (k: 'workMinutes' | 'lateMinutes' | 'overtimeMinutes') => rows.reduce((n, r) => n + r[k], 0);
  const title = { all: 'Attendance Report', late: 'Late Report', absent: 'Absent Report', overtime: 'Overtime Report', missing: 'Missing Punch Report', early: 'Early Out Report' }[effView];

  /** Print and Download PDF share one builder (lib/attendance-pdf), loaded only when used. */
  async function pdf(mode: 'print' | 'download') {
    if (!data) return;
    setPdfBusy(true);
    setPdfMsg(null);
    try {
      const m = await import('@/lib/attendance-pdf');
      const input = {
        letterhead: data.letterhead, timeZone: tz, from, to, department: deptName ?? null,
        employee: picked ? { name: picked.user.name, employeeId: picked.user.employeeId } : null,
        rows, policyAbsences: policyRows, truncated: data.truncated, maxRows: data.maxRows,
      };
      if (mode === 'download') m.downloadAttendancePdf(input);
      else if (!m.printAttendancePdf(input)) setPdfMsg({ ok: true, text: 'The browser blocked the print tab, so the PDF was downloaded instead.' });
    } catch (e) {
      setPdfMsg({ ok: false, text: `Could not build the PDF: ${errText(e)}` });
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <Field label="From" className="w-40"><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></Field>
        <Field label="To" className="w-40"><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={inputCls} /></Field>
        {!isSelf && (
          <>
            <Field label="Department" className="w-48">
              <select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setEmployeeId(''); }} className={inputCls}>
                <option value="">All departments</option>
                {(Array.isArray(depts.data) ? depts.data : []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            {printable && (
              <Field label="Employee" className="w-56">
                <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={inputCls}>
                  <option value="">All employees</option>
                  {peopleList.map((p) => <option key={p.id} value={p.id}>{p.user.name} ({p.user.employeeId})</option>)}
                </select>
              </Field>
            )}
            <Field label="Search" className="w-48"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or ID" className={inputCls} /></Field>
          </>
        )}
        {view === 'all' && (
          <Field label="Status" className="w-44">
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={inputCls}>
              <option value="">All</option>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              <option value="MISSING">Missing punch</option>
              <option value="EARLY">Early out</option>
            </select>
          </Field>
        )}
        {printable && (
          <div className="mb-0.5 flex gap-2">
            <button className={btnSecondary} onClick={() => pdf('print')} disabled={!items.length || pdfBusy}>Print</button>
            <button className={btnSecondary} onClick={() => pdf('download')} disabled={!items.length || pdfBusy}>{pdfBusy ? 'Building…' : 'Download PDF'}</button>
          </div>
        )}
      </div>
      {pdfMsg && <div className="print:hidden"><NoticeBar notice={pdfMsg} onClose={() => setPdfMsg(null)} /></div>}
      {data?.truncated && (
        <div className="print:hidden">
          <NoticeBar notice={{ ok: false, text: `Only the first ${data.maxRows.toLocaleString()} records are shown${printable ? ' and printed' : ''}. Narrow the dates, department or employee to see the rest.` }} />
        </div>
      )}

      {/* letterhead, printed only */}
      <div className="hidden border-b-2 border-slate-800 pb-2 print:block">
        <div className="text-lg font-bold">{data?.company ?? 'Hospital'}</div>
        <div className="flex justify-between text-sm">
          <span className="font-semibold">{title}</span>
          <span>{dayLabel(from)} – {dayLabel(to)}{deptName ? ` · ${deptName}` : ''}{status ? ` · ${status === 'MISSING' ? 'Missing punch' : status === 'EARLY' ? 'Early out' : STATUS_LABEL[status]}` : ''}</span>
        </div>
      </div>

      {data && items.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs print:hidden">
          {STATUSES.filter((s) => data.totals[s]).map((s) => (
            <span key={s} className="rounded-full border bg-white px-2.5 py-1">{STATUS_LABEL[s]} <b>{data.totals[s]}</b></span>
          ))}
          {!!data.totals.POLICY_ABSENT && <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-800">Policy absent <b>{data.totals.POLICY_ABSENT}</b></span>}
        </div>
      )}

      {from > to ? (
        <NoticeBar notice={{ ok: false, text: 'The start date is after the end date.' }} />
      ) : list.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(list.error) }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : items.length === 0 ? (
        <EmptyState title="Nothing to show" text={view === 'all' ? 'No attendance for these filters. Days appear once punches are synced and the shift is over.' : 'No matching days for these filters.'} />
      ) : (
        <div className="overflow-x-auto rounded-md border print:overflow-visible print:rounded-none print:border-0">
          <table className="w-full min-w-[860px] text-left text-sm print:min-w-0 print:text-[10px]">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 print:bg-white print:text-[9px] print:text-slate-800">
              <tr className="print:border-b print:border-slate-800">
                <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">Date</th>
                {!isSelf && <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">Employee</th>}
                <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">Shift</th>
                <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">In</th>
                <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">Out</th>
                <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">Worked</th>
                <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">Late</th>
                {view !== 'late' && <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">OT</th>}
                <th className="px-3 py-2.5 font-medium print:px-1 print:py-1">Status</th>
                <th className="px-3 py-2.5 print:hidden"><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody className="divide-y print:divide-slate-300">
              {items.map((it) => it.kind === 'policy' ? (
                <tr key={`p${it.a.id}`} className="break-inside-avoid bg-red-50/40 print:bg-white">
                  <td className="whitespace-nowrap px-3 py-2 print:px-1 print:py-0.5">{dayLabel(it.a.date)}</td>
                  {!isSelf && (
                    <td className="px-3 py-2 print:px-1 print:py-0.5">
                      <div className="font-medium">{it.a.employee.user.name} <span className="font-mono text-xs text-slate-500 print:text-[9px]">{it.a.employee.user.employeeId}</span></div>
                      <div className="text-xs text-slate-500 print:hidden">{it.a.employee.department?.name ?? '—'}</div>
                    </td>
                  )}
                  <td className="px-3 py-2 text-slate-600 print:px-1 print:py-0.5" colSpan={view !== 'late' ? 6 : 5}>
                    {it.a.policy.name}: {it.a.arrivalDates.length} {it.a.kind === 'GRACE' ? 'grace arrivals' : 'late days'} ({it.a.arrivalDates.map((d) => Number(d.slice(8))).join(', ')})
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 print:px-1 print:py-0.5">
                    <span className="print:hidden"><Badge tone="red">Policy absent</Badge></span>
                    <span className="hidden print:inline">Policy absent</span>
                  </td>
                  <td className="print:hidden"></td>
                </tr>
              ) : ((r) => (
                <tr key={r.id} className="break-inside-avoid">
                  <td className="whitespace-nowrap px-3 py-2 print:px-1 print:py-0.5">{dayLabel(r.date)}</td>
                  {!isSelf && (
                    <td className="px-3 py-2 print:px-1 print:py-0.5">
                      <div className="font-medium">{r.employee.user.name} <span className="font-mono text-xs text-slate-500 print:text-[9px]">{r.employee.user.employeeId}</span></div>
                      <div className="text-xs text-slate-500 print:hidden">{r.employee.department?.name ?? '—'}</div>
                    </td>
                  )}
                  <td className="px-3 py-2 text-slate-600 print:px-1 print:py-0.5">{r.shiftName ?? '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs print:px-1 print:py-0.5 print:text-[10px]">{clockOn(r.checkIn, r.date, tz)}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs print:px-1 print:py-0.5 print:text-[10px]">
                    {r.missingPunch ? <span className="text-red-700">missing</span> : clockOn(r.checkOut, r.date, tz)}
                  </td>
                  <td className="px-3 py-2 print:px-1 print:py-0.5">{mins(r.workMinutes)}</td>
                  <td className="px-3 py-2 print:px-1 print:py-0.5">{r.lateMinutes ? `${r.lateMinutes}m` : '—'}</td>
                  {view !== 'late' && <td className="px-3 py-2 print:px-1 print:py-0.5">{mins(r.overtimeMinutes)}</td>}
                  <td className="whitespace-nowrap px-3 py-2 print:px-1 print:py-0.5">
                    <span className="print:hidden"><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge></span>
                    <span className="hidden print:inline">{STATUS_LABEL[r.status]}</span>
                    {r.isManual && <span className="ml-1 text-xs text-slate-500" title={r.note ?? ''}>✎</span>}
                    {r.holidayName && <div className="text-xs text-slate-500">{r.holidayName}</div>}
                  </td>
                  <td className="px-3 py-2 text-right print:hidden">
                    <button className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setOpen({ employeeId: r.employeeId, date: r.date })}>Details</button>
                  </td>
                </tr>
              ))(it.r))}
            </tbody>
            <tfoot className="border-t-2 bg-slate-50 text-sm font-medium print:bg-white print:text-[10px]">
              <tr>
                <td className="px-3 py-2 print:px-1" colSpan={isSelf ? 4 : 5}>{rows.length} day record{rows.length === 1 ? '' : 's'}{policyRows.length ? `, ${policyRows.length} policy absent` : ''}</td>
                <td className="px-3 py-2 print:px-1">{mins(sum('workMinutes'))}</td>
                <td className="px-3 py-2 print:px-1">{sum('lateMinutes') ? `${sum('lateMinutes')}m` : '—'}</td>
                {view !== 'late' && <td className="px-3 py-2 print:px-1">{mins(sum('overtimeMinutes'))}</td>}
                <td className="px-3 py-2 print:px-1" colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="hidden pt-2 text-[9px] text-slate-500 print:block">Printed {new Date().toLocaleString()} · times in {tz}</p>

      {open && (
        <DayDetails
          token={token} employeeId={open.employeeId} date={open.date} canCorrect={canCorrect}
          onClose={() => setOpen(null)}
          onCorrect={(d) => { setOpen(null); onCorrect({ employee: d.employee, date: d.date }); }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ monthly

const MONTH_COLS: { key: AttendanceStatus; label: string }[] = [
  { key: 'PRESENT', label: 'Present' }, { key: 'GRACE', label: 'Grace' }, { key: 'LATE', label: 'Late' }, { key: 'ABSENT', label: 'Absent' },
  { key: 'HALF_DAY', label: 'Half day' }, { key: 'SHORT_HOURS', label: 'Short hrs' }, { key: 'ON_LEAVE', label: 'Leave' },
  { key: 'HOLIDAY', label: 'Holiday' }, { key: 'HOLIDAY_DUTY', label: 'Hol. duty' }, { key: 'WEEKLY_OFF', label: 'Off' },
];

function MonthlyView({ token, isSelf }: { token: string; isSelf: boolean }) {
  const [month, setMonth] = useState(localToday().slice(0, 7));
  const [departmentId, setDepartmentId] = useState('');
  const [q, setQ] = useState('');
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }), enabled: !isSelf });
  const params = new URLSearchParams({ month });
  if (departmentId) params.set('departmentId', departmentId);
  if (q.trim()) params.set('q', q.trim());
  const m = useQuery({ queryKey: ['attendance-monthly', params.toString()], queryFn: () => api<Monthly>(`/attendance/monthly?${params}`, { token }), enabled: /^\d{4}-\d{2}$/.test(month) });
  const rows = m.data?.rows ?? [];

  function csv() {
    const head = ['Employee ID', 'Name', 'Department', ...MONTH_COLS.map((c) => c.label), 'Policy absent', 'Missing punch', 'Worked (h)', 'Late (min)', 'Overtime (h)'];
    const lines = rows.map((r) => [
      r.employee.user.employeeId, r.employee.user.name, r.employee.department?.name ?? '',
      ...MONTH_COLS.map((c) => r.counts[c.key] ?? 0), r.policyAbsent, r.missingPunch, (r.workMinutes / 60).toFixed(2), r.lateMinutes, (r.overtimeMinutes / 60).toFixed(2),
    ]);
    const text = [head, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
    a.download = `monthly-attendance-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Month" className="w-44"><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls} /></Field>
        {!isSelf && (
          <>
            <Field label="Department" className="w-48">
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputCls}>
                <option value="">All departments</option>
                {(Array.isArray(depts.data) ? depts.data : []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="Search" className="w-48"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or ID" className={inputCls} /></Field>
          </>
        )}
        <button className={`${btnSecondary} mb-0.5`} onClick={csv} disabled={!rows.length}>Export CSV</button>
      </div>
      {m.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(m.error) }} />
      ) : m.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No employees" text="No one matches these filters for this month." />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="sticky left-0 bg-slate-50 px-3 py-2.5 font-medium">Employee</th>
                {MONTH_COLS.map((c) => <th key={c.key} className="px-2 py-2.5 text-center font-medium">{c.label}</th>)}
                <th className="px-2 py-2.5 text-center font-medium">Policy absent</th>
                <th className="px-2 py-2.5 text-center font-medium">Missing</th>
                <th className="px-2 py-2.5 text-right font-medium">Worked</th>
                <th className="px-2 py-2.5 text-right font-medium">Late</th>
                <th className="px-3 py-2.5 text-right font-medium">OT</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.employee.id}>
                  <td className="sticky left-0 bg-white px-3 py-2">
                    <div className="font-medium">{r.employee.user.name} <span className="font-mono text-xs text-slate-500">{r.employee.user.employeeId}</span></div>
                    <div className="text-xs text-slate-500">{r.employee.department?.name ?? '—'}</div>
                  </td>
                  {MONTH_COLS.map((c) => (
                    <td key={c.key} className={`px-2 py-2 text-center ${r.counts[c.key] && (c.key === 'ABSENT' || c.key === 'LATE') ? 'font-semibold text-red-700' : ''}`}>{r.counts[c.key] ?? <span className="text-slate-300">0</span>}</td>
                  ))}
                  <td className={`px-2 py-2 text-center ${r.policyAbsent ? 'font-semibold text-red-700' : ''}`}>{r.policyAbsent || <span className="text-slate-300">0</span>}</td>
                  <td className="px-2 py-2 text-center">{r.missingPunch || <span className="text-slate-300">0</span>}</td>
                  <td className="px-2 py-2 text-right">{mins(r.workMinutes)}</td>
                  <td className="px-2 py-2 text-right">{r.lateMinutes ? `${r.lateMinutes}m` : '—'}</td>
                  <td className="px-3 py-2 text-right">{mins(r.overtimeMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------- corrections

const CORR_TONE = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red' } as const;

function Corrections({ token, isStaff, onNotice, onChanged }: { token: string; isStaff: boolean; onNotice: (n: Notice) => void; onChanged: () => void }) {
  const [status, setStatus] = useState<CorrectionStatus | ''>('PENDING');
  const [rejecting, setRejecting] = useState<Correction | null>(null);
  const list = useQuery({ queryKey: ['corrections', status], queryFn: () => api<Correction[]>(`/attendance/corrections${status ? `?status=${status}` : ''}`, { token }) });
  const approve = useMutation({
    mutationFn: (c: Correction) => api<Correction>(`/attendance/corrections/${c.id}/approve`, { token, body: {} }),
    onSuccess: () => { onNotice({ ok: true, text: 'Correction approved and applied.' }); onChanged(); },
    onError: (e) => onNotice({ ok: false, text: errText(e) }),
  });
  const rows = Array.isArray(list.data) ? list.data : [];
  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-md border p-0.5 text-sm" role="group" aria-label="Status">
        {(['PENDING', 'APPROVED', 'REJECTED', ''] as const).map((s) => (
          <button key={s || 'all'} onClick={() => setStatus(s)} className={`rounded px-3 py-1.5 ${status === s ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}>
            {s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All'}
          </button>
        ))}
      </div>
      {list.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(list.error) }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState title={status === 'PENDING' ? 'Nothing waiting' : 'No corrections'} text={isStaff ? 'Corrections sent by managers and supervisors appear here for approval.' : 'Corrections you send to HR appear here.'} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5 font-medium">Employee</th>
                <th className="px-3 py-2.5 font-medium">Date</th>
                <th className="px-3 py-2.5 font-medium">Change</th>
                <th className="px-3 py-2.5 font-medium">Reason</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                {isStaff && <th className="px-3 py-2.5 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{c.employee?.user.name} <span className="font-mono text-xs text-slate-500">{c.employee?.user.employeeId}</span></div>
                    <div className="text-xs text-slate-500">{c.employee?.department?.name ?? '—'}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{dayLabel(c.date)}</td>
                  <td className="px-3 py-2">{[c.checkIn && `In ${c.checkIn}`, c.checkOut && `Out ${c.checkOut}`, c.setStatus && STATUS_LABEL[c.setStatus]].filter(Boolean).join(', ')}</td>
                  <td className="px-3 py-2">
                    {c.reason}
                    <div className="text-xs text-slate-500">by {c.requestedBy ?? 'unknown'}</div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={CORR_TONE[c.status]}>{c.status.charAt(0) + c.status.slice(1).toLowerCase()}</Badge>
                    {c.decisionNote && <div className="text-xs text-slate-500">{c.decisionNote}</div>}
                  </td>
                  {isStaff && (
                    <td className="px-3 py-2">
                      {c.status === 'PENDING' && (
                        <div className="flex justify-end gap-2">
                          <button className={btnPrimary} disabled={approve.isPending} onClick={() => approve.mutate(c)}>Approve</button>
                          <button className={btnDanger} onClick={() => setRejecting(c)}>Reject</button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rejecting && (
        <RejectForm token={token} c={rejecting} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); onNotice({ ok: true, text: 'Correction rejected.' }); onChanged(); }} />
      )}
    </div>
  );
}

function RejectForm({ token, c, onClose, onDone }: { token: string; c: Correction; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/attendance/corrections/${c.id}/reject`, { token, body: { note } });
      onDone();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Reject correction" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Reason *"><input required maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnDanger} disabled={busy}>{busy ? 'Rejecting…' : 'Reject'}</button>
        </div>
      </form>
    </Modal>
  );
}

// -------------------------------------------------------------- recalculate

function RecalcForm({ token, onClose, onDone }: { token: string; onClose: () => void; onDone: (msg: string) => void }) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(localToday());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone((await api<{ message: string }>('/attendance/recalculate', { token, body: { from, to } })).message);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Recalculate attendance" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <p className="text-sm text-slate-600">
          Works out these days again from the punches, current shifts and holidays. Use it after changing someone&apos;s shift or fixing old data.
          Days corrected by hand stay as they are.
        </p>
        <div className="grid grid-cols-2 gap-4">
          <Field label="From *"><input type="date" required value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></Field>
          <Field label="To *"><input type="date" required value={to} min={from} max={localToday()} onChange={(e) => setTo(e.target.value)} className={inputCls} /></Field>
        </div>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Working…' : 'Recalculate'}</button>
        </div>
      </form>
    </Modal>
  );
}
