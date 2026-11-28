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
    nav: [{ label: 'My Dashboard', href: '/dashboard' }, { label: 'My Attendance' }, { label: 'My Leave' }],
  },
  SUPERVISOR: {
    label: 'Supervisor',
    blurb: 'Approve leave and view attendance for your department team.',
    nav: [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Team Attendance' }, { label: 'Leave Approvals' }],
  },
  MANAGER: {
    label: 'Manager',
    blurb: 'Approve leave, view your team, plan the duty roster.',
    nav: [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Team Attendance' }, { label: 'Leave Approvals' }, { label: 'Duty Roster' }],
  },
  HR: {
    label: 'HR',
    blurb: 'Manage employees, departments, devices, leave policy and roster approvals.',
    nav: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Employees' },
      { label: 'Devices', href: '/devices' },
      { label: 'Attendance' },
      { label: 'Leave' },
      { label: 'Roster Approvals' },
      { label: 'Reports' },
    ],
  },
  ADMIN: {
    label: 'Administrator',
    blurb: 'Full system access.',
    nav: [
      { label: 'Dashboard', href: '/dashboard' },
      { label: 'Employees' },
      { label: 'Devices', href: '/devices' },
      { label: 'Attendance' },
      { label: 'Leave' },
      { label: 'Roster Approvals' },
      { label: 'Reports' },
      { label: 'Audit Log' },
    ],
  },
  DIRECTOR: {
    label: 'Director',
    blurb: 'Read-only, hospital-wide monitoring of attendance and leave.',
    nav: [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Devices', href: '/devices' }, { label: 'Attendance' }, { label: 'Leave' }],
  },
};

/** Roles allowed to open a screen; mirrors the backend @Roles() checks. */
export function canOpen(role: Role, href: string) {
  return ROLE_INFO[role].nav.some((n) => n.href === href);
}
