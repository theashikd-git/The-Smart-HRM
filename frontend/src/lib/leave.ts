import { Ref } from './hr';

export type LeaveKind = 'STANDARD' | 'COMPENSATORY' | 'MATERNITY' | 'UNPAID';
export type DayPart = 'FULL' | 'FIRST_HALF' | 'SECOND_HALF';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type LeaveCategory = 'PERMANENT' | 'PROVISION' | 'CONTRACTUAL' | 'TRIAL';

export interface LeaveType {
  id: number; name: string; code: string | null; kind: LeaveKind; isPaid: boolean; requiresDocument: boolean; allowHalfDay: boolean; isActive: boolean;
}
export interface LeavePolicyCell { leaveTypeId: number; category: LeaveCategory; daysPerYear: number; carryForward: boolean; maxCarryForward: number }
export interface Balance {
  leaveType: Pick<LeaveType, 'id' | 'name' | 'code' | 'kind' | 'isPaid' | 'allowHalfDay' | 'requiresDocument'>;
  entitled: number; carried: number; used: number; pending: number; available: number | null; eligible: boolean;
}
export interface Balances {
  employee: { id: number; name: string; employeeId: string; category: LeaveCategory; hiredDate: string };
  periodStart: string; periodEnd: string; types: Balance[];
}
export interface LeaveRequest {
  id: number; employeeId: number; leaveTypeId: number; startDate: string; endDate: string; dayPart: DayPart; days: number; reason: string;
  overtimeDate: string | null; status: LeaveStatus; currentLevel: number; cancelRequested: boolean; cancelReason: string | null;
  filedBy: string | null; filedById: number; createdAt: string; canDecide: boolean;
  chain: { level: number; userId: number | null; name: string | null }[];
  actions: { id: number; action: string; level: number | null; note: string | null; by: string | null; createdAt: string }[];
  employee: { id: number; userId: number; user: { name: string; employeeId: string }; department: Ref | null; designation: Ref | null };
  leaveType: Pick<LeaveType, 'id' | 'name' | 'code' | 'kind' | 'isPaid'>;
}
export interface Workflow {
  id: number; name: string; isActive: boolean;
  leaveTiers: { id: number; level: number; type: 'REPORTS_TO' | 'USER'; userId: number | null; user: { id: number; name: string; employeeId: string | null } | null }[];
}

export const CATEGORIES: { id: LeaveCategory; label: string }[] = [
  { id: 'PERMANENT', label: 'Permanent' }, { id: 'PROVISION', label: 'Provision' }, { id: 'CONTRACTUAL', label: 'Contractual' }, { id: 'TRIAL', label: 'Trial' },
];
export const KIND_LABEL: Record<LeaveKind, string> = { STANDARD: 'Standard', COMPENSATORY: 'Compensatory', MATERNITY: 'Maternity', UNPAID: 'Unpaid' };
export const STATUS_TONE: Record<LeaveStatus, 'slate' | 'green' | 'red' | 'amber'> = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red', CANCELLED: 'slate' };
export const statusLabel = (s: LeaveStatus) => s.charAt(0) + s.slice(1).toLowerCase();
export const ACTION_LABEL: Record<string, string> = {
  FILED: 'Filed', FILED_ON_BEHALF: 'Filed on behalf', APPROVED: 'Approved', REJECTED: 'Rejected', WITHDRAWN: 'Withdrawn',
  CANCEL_REQUESTED: 'Asked to cancel', CANCEL_APPROVED: 'Cancellation approved', CANCEL_REJECTED: 'Cancellation refused', CANCELLED: 'Cancelled',
};

const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
export function leaveDates(r: Pick<LeaveRequest, 'startDate' | 'endDate' | 'dayPart'>) {
  const half = r.dayPart === 'FIRST_HALF' ? ' (first half)' : r.dayPart === 'SECOND_HALF' ? ' (second half)' : '';
  return r.startDate === r.endDate ? fmt(r.startDate) + half : `${fmt(r.startDate)} – ${fmt(r.endDate)}`;
}
export const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
