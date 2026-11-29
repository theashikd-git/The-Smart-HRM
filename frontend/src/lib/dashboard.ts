import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { AttendanceStatus } from './attendance';
import { DayPart, LeaveStatus, Balance } from './leave';
import { DeviceStatus } from './devices';
import { useAuth } from '@/store/auth';

export interface Person { id: number; name: string; employeeId: string; department: string | null; designation: string | null }
export interface Tally { present: number; late: number; absent: number; onLeave: number; off: number }

export interface Overview {
  scope: 'hospital' | 'team';
  today: string;
  timeZone: string;
  company: string;
  totals: Tally & { employees: number; notMarked: number };
  trend: (Tally & { date: string })[];
  late: (Person & { status: AttendanceStatus; checkIn: string | null; lateMinutes: number; shift: string | null })[];
  onLeaveToday: LeaveItem[];
  upcomingLeave: LeaveItem[];
  departments: (Tally & { id: number | null; name: string; employees: number })[];
  team: (Person & { status: AttendanceStatus | null; checkIn: string | null; checkOut: string | null; shift: string | null })[] | null;
  punches: { id: number; time: string; name: string; employeeId: string; device: string | null }[];
  pending: { leave: number; corrections: number; roster: number; canDecide: boolean };
  devices: { id: number; name: string; location: string | null; status: DeviceStatus; isActive: boolean; lastSeenAt: string | null; lastSyncAt: string | null; lastError: string | null }[] | null;
  recentActivity: { id: number; action: string; entity: string | null; createdAt: string; by: string }[] | null;
}
export interface LeaveItem extends Person { employeeRef: number; leaveType: string; startDate: string; endDate: string; days: number; dayPart: DayPart }

export interface Analytics {
  today: string;
  since: string;
  growth: { month: string; hired: number; left: number; headcount: number }[];
  byDesignation: { name: string; count: number }[];
  byDepartment: { name: string; count: number }[];
  byEmploymentType: { name: string; count: number }[];
  monthly: (Tally & { month: string; lateRate: number; absentRate: number })[];
  punctuality: { name: string; present: number; late: number; absent: number; lateRate: number; absentRate: number }[];
  leaveYear: string;
  leaveByDepartment: { name: string; employees: number; approvedDays: number; pending: number; perEmployee: number }[];
  leaveByType: { name: string; days: number }[];
  coverage: { off: number; shifts: { shift: string; scheduled: number; present: number; late: number; absent: number; onLeave: number }[] };
}

export interface MyShift { name: string; startTime: string | null; endTime: string | null }
export interface MyDashboard {
  today: string;
  timeZone: string;
  profile: (Person & { hiredDate: string; defaultShift: string | null }) | null;
  todayAttendance?: { status: AttendanceStatus; checkIn: string | null; checkOut: string | null; lateMinutes: number; workMinutes: number; shiftName: string | null; scheduledStart: string | null; scheduledEnd: string | null } | null;
  month?: Tally & { grace: number; lateMinutes: number; overtimeMinutes: number; workMinutes: number };
  week?: { date: string; source: 'roster' | 'default'; off: boolean; shift: MyShift | null }[];
  balances?: Balance[];
  balancePeriod?: { start: string; end: string } | null;
  requests?: { id: number; leaveType: string; startDate: string; endDate: string; days: number; status: LeaveStatus; cancelRequested: boolean }[];
  upcomingHolidays: { id: number; name: string; startDate: string; endDate: string }[];
}

const STALE = 15_000;
function useDash<T>(path: string, enabled = true) {
  const { token } = useAuth();
  return useQuery({
    queryKey: ['dashboard', path],
    queryFn: () => api<T>(path, { token }),
    enabled: !!token && enabled,
    staleTime: STALE,
    refetchInterval: 60_000,
  });
}
export const useOverview = (enabled = true) => useDash<Overview>('/dashboard/overview', enabled);
export const useAnalytics = (enabled = true) => useDash<Analytics>('/dashboard/analytics', enabled);
export const useMyDashboard = (enabled = true) => useDash<MyDashboard>('/dashboard/me', enabled);

export const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
export const rate = (r: number) => `${Math.round(r * 1000) / 10}%`;
export const monthShort = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' });
export const shortDay = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
export function greeting(tz?: string) {
  const h = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: tz }));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
/** AUDIT_ACTION_NAME → "Audit action name". */
export const humanize = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
