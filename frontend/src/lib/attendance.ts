import { Ref } from './hr';

export type AttendanceStatus =
  | 'PRESENT' | 'LATE' | 'GRACE' | 'ABSENT' | 'HALF_DAY' | 'SHORT_HOURS' | 'ON_LEAVE' | 'HOLIDAY' | 'HOLIDAY_DUTY' | 'WEEKLY_OFF';

export const STATUS_LABEL: Record<AttendanceStatus, string> = {
  PRESENT: 'Present', LATE: 'Late', GRACE: 'Grace', ABSENT: 'Absent', HALF_DAY: 'Half day', SHORT_HOURS: 'Short hours',
  ON_LEAVE: 'On leave', HOLIDAY: 'Holiday', HOLIDAY_DUTY: 'Holiday duty', WEEKLY_OFF: 'Weekly off',
};
export const STATUS_TONE: Record<AttendanceStatus, 'slate' | 'green' | 'red' | 'amber'> = {
  PRESENT: 'green', LATE: 'red', GRACE: 'amber', ABSENT: 'red', HALF_DAY: 'amber', SHORT_HOURS: 'amber',
  ON_LEAVE: 'slate', HOLIDAY: 'slate', HOLIDAY_DUTY: 'green', WEEKLY_OFF: 'slate',
};
export const STATUSES = Object.keys(STATUS_LABEL) as AttendanceStatus[];

export interface AttEmployee { id: number; user: { name: string; employeeId: string }; department: Ref | null; designation: Ref | null }

export interface AttendanceRow {
  id: number; employeeId: number; date: string; status: AttendanceStatus; shiftName: string | null;
  scheduledStart: string | null; scheduledEnd: string | null; checkIn: string | null; checkOut: string | null;
  punchCount: number; missingPunch: boolean; workMinutes: number; lateMinutes: number; earlyOutMinutes: number; overtimeMinutes: number;
  holidayName: string | null; isManual: boolean; note: string | null; employee: AttEmployee;
}
export interface Letterhead { name: string; address: string | null; phone: string | null; email: string | null }
export interface AttendanceList {
  timeZone: string; company: string; letterhead: Letterhead; truncated: boolean; maxRows: number;
  totals: Partial<Record<AttendanceStatus | 'POLICY_ABSENT', number>>; rows: AttendanceRow[]; policyAbsences: PolicyAbsence[];
}

export interface MonthlyRow {
  employee: AttEmployee; counts: Partial<Record<AttendanceStatus, number>>;
  workMinutes: number; overtimeMinutes: number; lateMinutes: number; earlyOutMinutes: number; missingPunch: number; policyAbsent: number;
}
export interface Monthly { month: string; from: string; to: string; days: number; rows: MonthlyRow[] }

export type CorrectionStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export interface Correction {
  id: number; employeeId: number; date: string; checkIn: string | null; checkOut: string | null; setStatus: AttendanceStatus | null;
  reason: string; status: CorrectionStatus; requestedBy: string | null; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null;
  createdAt: string; employee?: AttEmployee; message?: string;
}

export interface DayDetail {
  employee: { id: number; name: string; employeeId: string }; date: string; timeZone: string;
  record: Omit<AttendanceRow, 'employee'> | null;
  punches: { id: number; punchTime: string; source: string; device: string | null }[];
  corrections: Correction[];
  policyAbsences: { id: number; kind: PolicyKind; policy: string; date: string; arrivalDates: string[] }[];
}

/** Clock time in the hospital's time zone. */
export function clock(iso: string | null, tz: string) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
}
/** Adds "+1" when a time falls on the next calendar day (night shifts). */
export function clockOn(iso: string | null, date: string, tz: string) {
  if (!iso) return '—';
  const d = new Date(iso).toLocaleDateString('en-CA', { timeZone: tz });
  return clock(iso, tz) + (d > date ? ' +1' : '');
}
export const mins = (m: number) => (m ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : '—');
export const dayLabel = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface PolicyAbsence {
  id: number; employeeId: number; policyId: number; kind: PolicyKind; date: string; arrivalDates: string[];
  employee: AttEmployee; policy: { name: string };
}

export type PolicyKind = 'GRACE' | 'LATE';
export type WindowUnit = 'DAYS' | 'WEEKS' | 'MONTHS';
export type ResetMode = 'WINDOW' | 'EVERY_N_DAYS' | 'NEVER';
export interface Policy {
  id: number; seriesId: number | null; version: number; name: string; kind: PolicyKind; isActive: boolean;
  effectiveFrom: string; effectiveTo: string | null; windowUnit: WindowUnit; windowLength: number; freeCount: number; perAbsent: number;
  resetMode: ResetMode; resetDays: number | null; appliesToAll: boolean; departmentIds: number[]; designationIds: number[];
  employeeIds: number[]; exceptEmployeeIds: number[]; absences: number;
  versions: { id: number; version: number; effectiveFrom: string; effectiveTo: string | null; perAbsent: number; freeCount: number }[];
  message?: string;
}

const UNIT: Record<WindowUnit, [string, string]> = { DAYS: ['day', 'days'], WEEKS: ['week', 'weeks'], MONTHS: ['calendar month', 'calendar months'] };
export const windowText = (p: Pick<Policy, 'windowUnit' | 'windowLength'>) =>
  p.windowLength === 1 ? `per ${UNIT[p.windowUnit][0]}` : `per ${p.windowLength} ${UNIT[p.windowUnit][1]}`;
export function ruleText(p: Pick<Policy, 'kind' | 'freeCount' | 'perAbsent' | 'windowUnit' | 'windowLength' | 'resetMode' | 'resetDays'>) {
  const what = p.kind === 'GRACE' ? 'grace arrivals' : 'late days';
  const free = p.kind === 'GRACE' && p.freeCount ? `${p.freeCount} free ${windowText(p)}, then ` : '';
  const reset = p.resetMode === 'WINDOW' ? `counted ${windowText(p)}` : p.resetMode === 'EVERY_N_DAYS' ? `counters reset every ${p.resetDays} days` : 'counters never reset';
  const text = `${free}every ${p.perAbsent} ${what} = 1 absent day; ${reset}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
