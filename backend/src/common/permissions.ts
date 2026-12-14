import { SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

const { ADMIN: A, HR: H, DIRECTOR: D, MANAGER: M, SUPERVISOR: S } = Role;

export interface PermissionDef {
  key: string;
  module: string;
  label: string;
  description?: string;
  /** Roles that have it unless the Roles & Permissions screen says otherwise. */
  defaults: Role[];
  /** Administrator-only, cannot be given to other roles (prevents lock-out). */
  adminOnly?: boolean;
}

/**
 * Every protected action in the API. Defaults equal the access each role had
 * before permissions became configurable. Self-service screens (own profile,
 * own attendance, own leave, holidays list, own calendar) are open to every
 * signed-in user and are not listed. Data scope still applies on top: a
 * Manager or Supervisor only ever sees their own department, a Supervisor
 * never a Manager, and Employees only themselves.
 */
export const PERMISSIONS: PermissionDef[] = [
  { key: 'dashboard.overview', module: 'Dashboard', label: 'View team/hospital overview', defaults: [A, H, D, M, S] },
  { key: 'dashboard.analytics', module: 'Dashboard', label: 'View analytics', defaults: [A, H, D] },

  { key: 'employees.view', module: 'Employees', label: 'View employees', description: 'Managers/Supervisors only see their department', defaults: [A, H, D, M, S] },
  { key: 'employees.create', module: 'Employees', label: 'Add employees', defaults: [A, H] },
  { key: 'employees.edit', module: 'Employees', label: 'Edit employees', defaults: [A, H] },
  { key: 'employees.resign', module: 'Employees', label: 'Resign / reinstate', defaults: [A, H] },
  { key: 'employees.resetPassword', module: 'Employees', label: 'Reset employee passwords', defaults: [A, H] },

  { key: 'users.view', module: 'Users & Roles', label: 'View user accounts', defaults: [A, H] },
  { key: 'users.manage', module: 'Users & Roles', label: 'Add / edit users, reset passwords', description: 'Administrator accounts stay Administrator-only', defaults: [A, H] },
  { key: 'permissions.manage', module: 'Users & Roles', label: 'Change role permissions', defaults: [A], adminOnly: true },

  { key: 'organization.view', module: 'Organization', label: 'View departments and designations', defaults: [A, H, D, M, S] },
  { key: 'organization.manage', module: 'Organization', label: 'Add / edit / delete departments and designations', defaults: [A, H] },
  { key: 'company.edit', module: 'Organization', label: 'Edit company profile', defaults: [A] },

  { key: 'shifts.view', module: 'Shifts', label: 'View shifts', defaults: [A, H, D, M, S] },
  { key: 'shifts.manage', module: 'Shifts', label: 'Add / edit / delete shifts', defaults: [A, H] },

  { key: 'holidays.manage', module: 'Holidays', label: 'Add / edit / delete holidays', description: 'Everyone can view holidays', defaults: [A, H] },

  { key: 'devices.view', module: 'Devices', label: 'View devices, logs and punches', defaults: [A, H, D] },
  { key: 'devices.manage', module: 'Devices', label: 'Add / edit devices, sync, send or import employees', defaults: [A, H] },
  { key: 'devices.delete', module: 'Devices', label: 'Remove devices', defaults: [A] },

  { key: 'attendance.corrections', module: 'Attendance', label: 'Request attendance corrections', defaults: [A, H, M, S] },
  { key: 'attendance.approve', module: 'Attendance', label: 'Approve / reject corrections', defaults: [A, H] },
  { key: 'attendance.recalculate', module: 'Attendance', label: 'Recalculate attendance', defaults: [A, H] },
  { key: 'attendancePolicies.view', module: 'Attendance', label: 'View attendance policies', defaults: [A, H, D] },
  { key: 'attendancePolicies.manage', module: 'Attendance', label: 'Manage attendance policies', defaults: [A, H] },

  { key: 'leave.cancel', module: 'Leave', label: 'Cancel approved leave', defaults: [A, H, M] },
  { key: 'leave.setup.view', module: 'Leave', label: 'View leave policy and workflows', defaults: [A, H, D] },
  { key: 'leave.setup.manage', module: 'Leave', label: 'Manage leave types, policy and workflows', defaults: [A, H] },

  { key: 'roster.edit', module: 'Duty Roster', label: 'Plan the duty roster', defaults: [A, H, M, S] },
  { key: 'roster.approve', module: 'Duty Roster', label: 'Approve past-date roster changes', defaults: [A, H] },

  { key: 'reports.view', module: 'Reports', label: 'View reports (attendance, leave, employees)', description: 'Managers/Supervisors only see their department', defaults: [A, H, D] },
  { key: 'audit.view', module: 'Reports', label: 'View the activity (audit) log', defaults: [A] },
];

export const PERMISSION_KEYS = new Set(PERMISSIONS.map((p) => p.key));
export const PERMISSION_BY_KEY = new Map(PERMISSIONS.map((p) => [p.key, p]));

export const PERMISSION_KEY = 'permission';
/** The permission a route needs (checked by PermissionsGuard against the role's current permissions). */
export const Permission = (key: string) => {
  if (!PERMISSION_KEYS.has(key)) throw new Error(`Unknown permission ${key}`);
  return SetMetadata(PERMISSION_KEY, key);
};
