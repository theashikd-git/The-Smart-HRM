import { Role } from './api';

export interface NavItem {
  label: string;
  /** Set when the screen exists; items without href are shown as "Soon". */
  href?: string;
  /** Permission needed to see it (set per role on Roles & Permissions). */
  perm?: string;
}

export const ROLE_INFO: Record<Role, { label: string; blurb: string; nav: NavItem[] }> = {
  EMPLOYEE: {
    label: 'Employee',
    blurb: 'View your attendance and leave balance, and request leave.',
    nav: [{ label: 'My Dashboard', href: '/dashboard' }, { label: 'My Profile', href: '/profile' }, { label: 'Holidays', href: '/holidays' }, { label: 'My Attendance', href: '/attendance' }, { label: 'My Leave', href: '/leave' }, { label: 'My Calendar', href: '/roster' }],
  },
  SUPERVISOR: {
    label: 'Supervisor',
    blurb: 'Approve leave and view attendance for your department team.',
    nav: [{ label: 'Dashboard', href: '/dashboard' }, { label: 'My Team', href: '/employees', perm: 'employees.view' }, { label: 'My Profile', href: '/profile' }, { label: 'Holidays', href: '/holidays' }, { label: 'Team Attendance', href: '/attendance' }, { label: 'Leave', href: '/leave' }, { label: 'Duty Roster', href: '/roster' }],
  },
  MANAGER: {
    label: 'Manager',
    blurb: 'Approve leave, view your team, plan the duty roster.',
    nav: [{ label: 'Dashboard', href: '/dashboard' }, { label: 'My Team', href: '/employees', perm: 'employees.view' }, { label: 'My Profile', href: '/profile' }, { label: 'Holidays', href: '/holidays' }, { label: 'Team Attendance', href: '/attendance' }, { label: 'Leave', href: '/leave' }, { label: 'Duty Roster', href: '/roster' }],
  },
  HR: {
    label: 'HR',
    blurb: 'Manage employees, departments, devices, leave policy and roster approvals.',
    nav: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Employees', href: '/employees', perm: 'employees.view' },
      { label: 'Users & Roles', href: '/users', perm: 'users.view' },
      { label: 'Organization', href: '/organization', perm: 'organization.view' },
      { label: 'Shifts', href: '/shifts', perm: 'shifts.view' },
      { label: 'Holidays', href: '/holidays' },
      { label: 'Devices', href: '/devices', perm: 'devices.view' },
      { label: 'Attendance', href: '/attendance' },
      { label: 'Leave', href: '/leave' },
      { label: 'Duty Roster', href: '/roster' },
      { label: 'Roster Approvals', href: '/roster/approvals', perm: 'roster.approve' },
      { label: 'Reports', href: '/reports', perm: 'reports.view' },
    ],
  },
  ADMIN: {
    label: 'Administrator',
    blurb: 'Full system access.',
    nav: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Employees', href: '/employees', perm: 'employees.view' },
      { label: 'Users & Roles', href: '/users', perm: 'users.view' },
      { label: 'Roles & Permissions', href: '/permissions', perm: 'permissions.manage' },
      { label: 'Organization', href: '/organization', perm: 'organization.view' },
      { label: 'Shifts', href: '/shifts', perm: 'shifts.view' },
      { label: 'Holidays', href: '/holidays' },
      { label: 'Devices', href: '/devices', perm: 'devices.view' },
      { label: 'Attendance', href: '/attendance' },
      { label: 'Leave', href: '/leave' },
      { label: 'Duty Roster', href: '/roster' },
      { label: 'Roster Approvals', href: '/roster/approvals', perm: 'roster.approve' },
      { label: 'Reports', href: '/reports', perm: 'reports.view' },
      { label: 'Audit Log', href: '/audit', perm: 'audit.view' },
    ],
  },
  DIRECTOR: {
    label: 'Director',
    blurb: 'Read-only, hospital-wide monitoring of attendance and leave.',
    nav: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Employees', href: '/employees', perm: 'employees.view' },
      { label: 'My Profile', href: '/profile' },
      { label: 'Devices', href: '/devices', perm: 'devices.view' },
      { label: 'Holidays', href: '/holidays' },
      { label: 'Attendance', href: '/attendance' },
      { label: 'Leave', href: '/leave' },
      { label: 'Duty Roster', href: '/roster' },
      { label: 'Reports', href: '/reports', perm: 'reports.view' },
    ],
  },
};

/** Screens a role can gain through Roles & Permissions, in menu order. */
const GRANTABLE: NavItem[] = [
  { label: 'Employees', href: '/employees', perm: 'employees.view' },
  { label: 'Users & Roles', href: '/users', perm: 'users.view' },
  { label: 'Organization', href: '/organization', perm: 'organization.view' },
  { label: 'Shifts', href: '/shifts', perm: 'shifts.view' },
  { label: 'Devices', href: '/devices', perm: 'devices.view' },
  { label: 'Roster Approvals', href: '/roster/approvals', perm: 'roster.approve' },
  { label: 'Reports', href: '/reports', perm: 'reports.view' },
  { label: 'Audit Log', href: '/audit', perm: 'audit.view' },
];

/**
 * The menu for a role: its own items the role is still allowed to see, plus
 * screens it was given on Roles & Permissions. The backend enforces the same
 * permissions on every request.
 */
export function navFor(role: Role, can: (perm: string) => boolean): NavItem[] {
  const own = ROLE_INFO[role].nav.filter((n) => !n.perm || can(n.perm));
  const extra = GRANTABLE.filter((g) => can(g.perm!) && !ROLE_INFO[role].nav.some((n) => n.href === g.href));
  return [...own, ...extra];
}
