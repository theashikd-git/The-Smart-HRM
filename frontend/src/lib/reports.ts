import { Letterhead } from './attendance';

export interface ReportHeader { timeZone: string; letterhead: Letterhead; generatedAt: string; truncated: boolean; maxRows: number }
interface Person { id: number; user: { name: string; employeeId: string }; department: { id: number; name: string } | null; designation: { id: number; name: string } | null }

export interface AttendanceReportRow {
  employee: Person; present: number; late: number; grace: number; halfDay: number; absent: number; policyAbsent: number; onLeave: number;
  holiday: number; holidayDuty: number; weeklyOff: number; missingPunch: number; workMinutes: number; lateMinutes: number; earlyOutMinutes: number; overtimeMinutes: number;
}
export interface AttendanceReport extends ReportHeader { from: string; to: string; days: number; totals: Record<string, number>; rows: AttendanceReportRow[] }

export type { LeaveStatus } from './leave';
import type { LeaveStatus } from './leave';
export interface LeaveReportRow {
  id: number; startDate: string; endDate: string; dayPart: string; days: number; reason: string; status: LeaveStatus; createdAt: string; decidedAt: string | null;
  leaveType: { id: number; name: string; isPaid: boolean }; employee: Person;
}
export interface LeaveReport extends ReportHeader {
  from: string; to: string;
  summary: { leaveType: string; isPaid: boolean; requests: number; approvedDays: number; pendingDays: number; employees: number }[];
  rows: LeaveReportRow[];
}

export interface EmployeeReportRow {
  id: number; employeeId: string; name: string; role: string; department: string | null; designation: string | null; shift: string | null;
  employmentType: string; leaveCategory: string; hiredDate: string; status: 'ACTIVE' | 'RESIGNED'; resignedDate: string | null; phone: string | null;
}
export interface EmployeeReport extends ReportHeader {
  from: string | null; to: string | null;
  summary: { department: string; active: number; resigned: number; joined: number; left: number }[];
  rows: EmployeeReportRow[];
}

export interface AuditRow {
  id: number; action: string; entity: string | null; details: unknown; ip: string | null; createdAt: string;
  user: { name: string; role: string; email: string | null; employeeId: string | null } | null;
}
export interface AuditPage { timeZone: string; page: number; pageSize: number; total: number; pages: number; rows: AuditRow[] }

/** A column shared by the screen table, the CSV file and the printout. */
export interface Col<T> { label: string; get: (r: T) => string | number; right?: boolean }

export const hours = (m: number) => (m / 60).toFixed(2);
export const pretty = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

/** Downloads rows as a CSV file Excel opens correctly (UTF-8 with BOM). */
export function downloadCsv<T>(file: string, cols: Col<T>[], rows: T[], extra: (string | number)[][] = []) {
  const lines = [cols.map((c) => c.label), ...rows.map((r) => cols.map((c) => c.get(r))), ...extra];
  const text = lines.map((l) => l.map((v) => `"${csvSafe(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // revoking at once can cancel the download in some browsers
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/**
 * Text that starts with = + - @ (or a tab/return) is run as a formula by Excel, so a name or
 * reason typed as "=HYPERLINK(...)" could do harm when the file is opened. Such text gets a
 * leading apostrophe; real numbers are left alone.
 */
function csvSafe(v: string | number | null | undefined) {
  if (typeof v === 'number') return String(v);
  const s = String(v ?? '');
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
}
