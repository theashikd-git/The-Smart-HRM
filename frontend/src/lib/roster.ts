import { Ref, ShiftType } from './hr';

export type RosterState = 'ACTIVE' | 'PENDING' | 'REMOVAL_PENDING';
export type RosterAction = 'SHIFT' | 'OFF' | 'CLEAR';

export interface RosterShift {
  id: number; name: string; code: string | null; type: ShiftType; startTime: string | null; endTime: string | null;
  requiredMinutes: number | null; breakMinutes: number; departmentId: number | null;
}
export interface RosterEmployee {
  id: number; name: string; employeeId: string; role: string; department: Ref | null; designation: string | null; defaultShiftId: number | null; hiredDate: string;
}
export interface RosterEntry {
  id: number; employeeId: number; date: string; shiftId: number | null; isOff: boolean; state: RosterState;
  prevExists: boolean; prevShiftId: number | null; prevIsOff: boolean; reason: string | null; requestedBy: string | null; requestedAt: string | null; updatedAt: string;
}
export interface RosterView {
  from: string; to: string; today: string; canEdit: boolean; pastApplies: boolean;
  employees: RosterEmployee[]; entries: RosterEntry[]; shifts: RosterShift[];
  attendance: { employeeId: number; date: string; status: string }[];
  leave: { employeeId: number; date: string; name: string; half: boolean }[];
  holidays: { date: string; name: string }[];
}
export interface RosterRequest extends RosterEntry {
  kind: 'NEW' | 'CHANGE' | 'CLEAR';
  employee: { id: number; name: string; employeeId: string; department: Ref | null };
  shift: Pick<RosterShift, 'id' | 'name' | 'code' | 'startTime' | 'endTime'> | null;
  prevShift: Pick<RosterShift, 'id' | 'name' | 'code' | 'startTime' | 'endTime'> | null;
}

/** A staged (unsaved) edit for one cell. */
export interface Edit { action: RosterAction; shiftId?: number }
export const cellKey = (employeeId: number, date: string) => `${employeeId}:${date}`;

// ---- dates as YYYY-MM-DD strings (no time zone surprises)
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
export const weekday = (s: string) => parse(s).getUTCDay();
export const eachDay = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
/** Weeks start on Saturday (Friday/Saturday weekend). */
export const WEEK_START = 6;
export const weekStart = (s: string) => addDays(s, -((weekday(s) - WEEK_START + 7) % 7));
export const monthStart = (s: string) => `${s.slice(0, 7)}-01`;
export const monthEnd = (s: string) => { const d = parse(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return fmt(d); };
export const addMonths = (s: string, n: number) => { const d = parse(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + n); return fmt(d); };
export const monthIndex = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayLabel = (s: string) => parse(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const longDate = (s: string) => parse(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const monthLabel = (s: string) => parse(s).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

// ---- shifts
const PALETTE = [
  'bg-sky-100 text-sky-800 border-sky-200',
  'bg-violet-100 text-violet-800 border-violet-200',
  'bg-emerald-100 text-emerald-800 border-emerald-200',
  'bg-orange-100 text-orange-800 border-orange-200',
  'bg-pink-100 text-pink-800 border-pink-200',
  'bg-teal-100 text-teal-800 border-teal-200',
  'bg-indigo-100 text-indigo-800 border-indigo-200',
  'bg-lime-100 text-lime-800 border-lime-200',
];
export const OFF_CLS = 'bg-slate-100 text-slate-500 border-slate-200';
export const shiftColor = (shifts: RosterShift[], id: number) => PALETTE[Math.max(0, shifts.findIndex((s) => s.id === id)) % PALETTE.length];
export const shiftCode = (s: Pick<RosterShift, 'name' | 'code'>) =>
  s.code || s.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase();
export const shiftTimes = (s: Pick<RosterShift, 'startTime' | 'endTime'> & { requiredMinutes?: number | null }) =>
  s.startTime && s.endTime ? `${s.startTime}–${s.endTime}` : s.requiredMinutes ? `${s.requiredMinutes / 60} h flexible` : 'Flexible';
/** Working minutes of one duty of this shift. */
export function dutyMinutes(s: RosterShift) {
  if (s.startTime && s.endTime) {
    const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    let d = m(s.endTime) - m(s.startTime);
    if (d <= 0) d += 1440;
    return Math.max(0, d - s.breakMinutes);
  }
  return s.requiredMinutes ?? 0;
}
export const hours = (min: number) => `${Math.round((min / 60) * 10) / 10} h`;
/** Shifts an employee may get: general ones and their department's. */
export const shiftsFor = (shifts: RosterShift[], e: RosterEmployee) => shifts.filter((s) => !s.departmentId || s.departmentId === e.department?.id);

/** Small seeded random, so one click gives one result. */
export function random(seed = Date.now()) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(xs: T[], rnd: () => number) {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const ATT_DOT: Record<string, { cls: string; label: string }> = {
  PRESENT: { cls: 'bg-emerald-500', label: 'Present' },
  GRACE: { cls: 'bg-emerald-500', label: 'Present (grace)' },
  HOLIDAY_DUTY: { cls: 'bg-emerald-500', label: 'Holiday duty' },
  LATE: { cls: 'bg-amber-500', label: 'Late' },
  HALF_DAY: { cls: 'bg-amber-500', label: 'Half day' },
  SHORT_HOURS: { cls: 'bg-amber-500', label: 'Short hours' },
  ABSENT: { cls: 'bg-red-500', label: 'Absent' },
  ON_LEAVE: { cls: 'bg-sky-500', label: 'On leave' },
};
