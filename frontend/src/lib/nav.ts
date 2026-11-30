import { Role } from './api';

export interface NavItem {
  label: string;
  /** Set when the screen exists; items without href are shown as "Soon". */
  href?: string;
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
    nav: [{ label: 'Dashboard', href: '/dashboard' }, { label: 'My Team', href: '/employees' }, { label: 'My Profile', href: '/profile' }, { label: 'Holidays', href: '/holidays' }, { label: 'Team Attendance', href: '/attendance' }, { label: 'Leave', href: '/leave' }, { label: 'Duty Roster', href: '/roster' }],
  },
  MANAGER: {
    label: 'Manager',
    blurb: 'Approve leave, view your team, plan the duty roster.',
    nav: [{ label: 'Dashboard', href: '/dashboard' }, { label: 'My Team', href: '/employees' }, { label: 'My Profile', href: '/profile' }, { label: 'Holidays', href: '/holidays' }, { label: 'Team Attendance', href: '/attendance' }, { label: 'Leave', href: '/leave' }, { label: 'Duty Roster', href: '/roster' }],
  },
  HR: {
    label: 'HR',
    blurb: 'Manage employees, departments, devices, leave policy and roster approvals.',
    nav: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Employees', href: '/employees' },
      { label: 'Users & Roles', href: '/users' },
      { label: 'Organization', href: '/organization' },
      { label: 'Shifts', href: '/shifts' },
      { label: 'Holidays', href: '/holidays' },
      { label: 'Devices', href: '/devices' },
      { label: 'Attendance', href: '/attendance' },
      { label: 'Leave', href: '/leave' },
      { label: 'Duty Roster', href: '/roster' },
      { label: 'Roster Approvals', href: '/roster/approvals' },
      { label: 'Reports' },
    ],
  },
  ADMIN: {
    label: 'Administrator',
    blurb: 'Full system access.',
    nav: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Employees', href: '/employees' },
      { label: 'Users & Roles', href: '/users' },
      { label: 'Organization', href: '/organization' },
      { label: 'Shifts', href: '/shifts' },
      { label: 'Holidays', href: '/holidays' },
      { label: 'Devices', href: '/devices' },
      { label: 'Attendance', href: '/attendance' },
      { label: 'Leave', href: '/leave' },
      { label: 'Duty Roster', href: '/roster' },
      { label: 'Roster Approvals', href: '/roster/approvals' },
      { label: 'Reports' },
      { label: 'Audit Log' },
    ],
  },
  DIRECTOR: {
    label: 'Director',
    blurb: 'Read-only, hospital-wide monitoring of attendance and leave.',
    nav: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Employees', href: '/employees' },
      { label: 'My Profile', href: '/profile' },
      { label: 'Devices', href: '/devices' },
      { label: 'Holidays', href: '/holidays' },
      { label: 'Attendance', href: '/attendance' },
      { label: 'Leave', href: '/leave' },
      { label: 'Duty Roster', href: '/roster' },
    ],
  },
};

/** Roles allowed to open a screen; mirrors the backend @Roles() checks. */
export function canOpen(role: Role, href: string) {
  return ROLE_INFO[role].nav.some((n) => n.href === href);
}
