import { Role } from './api';

export interface Ref { id: number; name: string }

export interface Department {
  id: number; name: string; code: string | null; description: string | null; isActive: boolean;
  managerId: number | null; manager: { id: number; user: { name: string; employeeId: string } } | null;
  designations: Ref[]; _count: { employees: number };
}
export interface Designation {
  id: number; name: string; description: string | null; isActive: boolean;
  departments: Ref[]; _count: { employees: number };
}
export interface Company {
  id: number; name: string; code: string | null; address: string | null; phone: string | null; email: string | null; website: string | null;
  timeZone: string | null; officeStart: string | null; officeEnd: string | null; workingDays: number[];
}

export type ShiftType = 'FIXED' | 'FLEXIBLE';
export interface Shift {
  id: number; name: string; code: string | null; type: ShiftType;
  startTime: string | null; endTime: string | null; requiredMinutes: number | null;
  graceMinutes: number; breakMinutes: number; overtimeAfterMinutes: number; weeklyOffDays: number[]; isActive: boolean;
  departmentId: number | null; department: Ref | null;
  workMinutes: number; overnight: boolean; _count: { employees: number };
}

export type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN';
export type LeaveCategory = 'PERMANENT' | 'PROVISION' | 'CONTRACTUAL' | 'TRIAL';
export interface Employee {
  id: number; userId: number; employeeId: string; name: string; role: Role;
  user: { id: number; name: string; employeeId: string; role: Role; isActive: boolean; mustChangePassword: boolean };
  department: Ref | null; designation: Ref | null;
  shift: { id: number; name: string; type: ShiftType; startTime: string | null; endTime: string | null } | null;
  reportsTo: { id: number; user: { name: string; employeeId: string } } | null;
  departmentId: number | null; designationId: number | null; shiftId: number | null; reportsToId: number | null;
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | null; dateOfBirth?: string | null; bloodGroup?: string | null;
  maritalStatus?: 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED' | null; nationalId?: string | null;
  phone: string | null; personalEmail?: string | null; address?: string | null;
  emergencyContactName?: string | null; emergencyContactPhone?: string | null;
  hiredDate: string; deviceUserId: string; rfidCard?: string | null; policyExempt: boolean;
  policyExemptUntil: string | null; policyExemptReason?: string | null;
  employmentType: EmploymentType; leaveCategory: LeaveCategory; trialEndDate: string | null; salary?: number | null;
  status: 'ACTIVE' | 'RESIGNED'; resignedDate: string | null; resignReason: string | null;
}

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const ROLE_LABEL: Record<Role, string> = {
  EMPLOYEE: 'Employee', SUPERVISOR: 'Supervisor', MANAGER: 'Manager', DIRECTOR: 'Director', HR: 'HR', ADMIN: 'Administrator',
};
export const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  FULL_TIME: 'Full time', PART_TIME: 'Part time', CONTRACT: 'Contract', INTERN: 'Intern',
};
export const LEAVE_CATEGORY_LABEL: Record<LeaveCategory, string> = {
  PERMANENT: 'Permanent', PROVISION: 'Provision (probation)', CONTRACTUAL: 'Contractual', TRIAL: 'Trial',
};
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const fmtDay = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString(undefined, { timeZone: 'UTC' }) : '—');
export const hours = (min: number) => `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ''}`;
export function shiftLabel(s: { type: ShiftType; startTime: string | null; endTime: string | null; name: string }) {
  if (s.type === 'FIXED' && s.startTime && s.endTime) return `${s.name} (${s.startTime}–${s.endTime})`;
  return `${s.name} (flexible)`;
}
