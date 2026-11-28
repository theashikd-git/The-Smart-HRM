import { AttendanceStatus, ShiftType } from '@prisma/client';
import { addDays, weekday, zonedTime } from '../common/tz';

/**
 * Pure attendance rules: one employee, one date, the punches around it -> one daily record.
 * No database access here, so the rules are easy to test and to reuse for recalculation.
 */

export interface ShiftRule {
  id: number;
  name: string;
  type: ShiftType;
  startTime: string | null;
  endTime: string | null;
  requiredMinutes: number | null;
  graceMinutes: number;
  breakMinutes: number;
  overtimeAfterMinutes: number;
  weeklyOffDays: number[];
}

export interface CompanyRule {
  officeStart: string | null;
  officeEnd: string | null;
  workingDays: number[];
}

export interface Schedule {
  shiftId: number | null;
  shiftName: string | null;
  type: 'FIXED' | 'FLEXIBLE';
  start: Date | null; // fixed: shift start; flexible: earliest start, if set
  end: Date | null; // fixed: shift end; flexible: latest end, if set
  windowStart: Date; // punches in [windowStart, windowEnd) belong to this day
  windowEnd: Date;
  requiredMinutes: number;
  graceMinutes: number;
  breakMinutes: number;
  overtimeAfterMinutes: number;
  offDay: boolean;
}

export interface DayResult {
  status: AttendanceStatus;
  shiftId: number | null;
  shiftName: string | null;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  checkIn: Date | null;
  checkOut: Date | null;
  punchCount: number;
  missingPunch: boolean;
  workMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  overtimeMinutes: number;
  holidayName: string | null;
}

const H = 3_600_000;
const MIN = 60_000;
const hm = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const mins = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / MIN);

/** Scheduled working minutes of a fixed time range, less the break. */
function spanMinutes(start: string, end: string, breakMinutes: number) {
  let m = hm(end) - hm(start);
  if (m <= 0) m += 24 * 60;
  return Math.max(0, m - breakMinutes);
}

/**
 * The duty for a date: the employee's shift, or the company office hours when they have none.
 * Weekly off days come from the shift, or from the company working days.
 */
export function buildSchedule(ymd: string, shift: ShiftRule | null, company: CompanyRule, tz: string): Schedule {
  const wd = weekday(ymd);
  const at = (d: string, t: string) => zonedTime(d, t, tz);
  if (shift?.type === ShiftType.FIXED && shift.startTime && shift.endTime) {
    const start = at(ymd, shift.startTime);
    const end = at(hm(shift.endTime) <= hm(shift.startTime) ? addDays(ymd, 1) : ymd, shift.endTime);
    return {
      shiftId: shift.id, shiftName: shift.name, type: 'FIXED', start, end,
      windowStart: new Date(start.getTime() - 4 * H), windowEnd: new Date(end.getTime() + 6 * H),
      requiredMinutes: spanMinutes(shift.startTime, shift.endTime, shift.breakMinutes),
      graceMinutes: shift.graceMinutes, breakMinutes: shift.breakMinutes, overtimeAfterMinutes: shift.overtimeAfterMinutes,
      offDay: shift.weeklyOffDays.includes(wd),
    };
  }
  if (shift) {
    // flexible: only a number of hours; an optional earliest start / latest end
    let start: Date | null = null, end: Date | null = null;
    let windowStart = at(ymd, '03:00'), windowEnd = at(addDays(ymd, 1), '03:00');
    if (shift.startTime && shift.endTime) {
      start = at(ymd, shift.startTime);
      end = at(hm(shift.endTime) <= hm(shift.startTime) ? addDays(ymd, 1) : ymd, shift.endTime);
      windowStart = new Date(start.getTime() - 2 * H);
      windowEnd = new Date(end.getTime() + 4 * H);
    }
    return {
      shiftId: shift.id, shiftName: shift.name, type: 'FLEXIBLE', start, end, windowStart, windowEnd,
      requiredMinutes: shift.requiredMinutes ?? 0, graceMinutes: 0, breakMinutes: shift.breakMinutes,
      overtimeAfterMinutes: shift.overtimeAfterMinutes, offDay: shift.weeklyOffDays.includes(wd),
    };
  }
  const offDay = company.workingDays.length > 0 && !company.workingDays.includes(wd);
  if (company.officeStart && company.officeEnd) {
    const start = at(ymd, company.officeStart);
    const end = at(hm(company.officeEnd) <= hm(company.officeStart) ? addDays(ymd, 1) : ymd, company.officeEnd);
    return {
      shiftId: null, shiftName: 'Office hours', type: 'FIXED', start, end,
      windowStart: new Date(start.getTime() - 4 * H), windowEnd: new Date(end.getTime() + 6 * H),
      requiredMinutes: spanMinutes(company.officeStart, company.officeEnd, 0),
      graceMinutes: 0, breakMinutes: 0, overtimeAfterMinutes: 0, offDay,
    };
  }
  return {
    shiftId: null, shiftName: null, type: 'FLEXIBLE', start: null, end: null,
    windowStart: at(ymd, '03:00'), windowEnd: at(addDays(ymd, 1), '03:00'),
    requiredMinutes: 8 * 60, graceMinutes: 0, breakMinutes: 0, overtimeAfterMinutes: 0, offDay,
  };
}

/** A rostered duty for one day: a shift, or a day off. */
export interface RosterDuty {
  shift: ShiftRule | null;
  off: boolean;
}

/**
 * The schedule for a day, with the roster first: a rostered shift is a working day even on the
 * shift's usual weekly off day, and a rostered day off is a weekly off. No roster = the default shift.
 */
export function scheduleFor(ymd: string, defaultShift: ShiftRule | null, duty: RosterDuty | undefined, company: CompanyRule, tz: string): Schedule {
  if (duty?.off) return { ...buildSchedule(ymd, defaultShift, company, tz), offDay: true };
  if (duty?.shift) return { ...buildSchedule(ymd, duty.shift, company, tz), offDay: false };
  return buildSchedule(ymd, defaultShift, company, tz);
}

/** Punches a couple of minutes apart are one punch (people press twice). */
export function cleanPunches(punches: Date[]) {
  const sorted = [...punches].sort((a, b) => a.getTime() - b.getTime());
  const out: Date[] = [];
  for (const p of sorted) if (!out.length || p.getTime() - out[out.length - 1].getTime() >= 2 * MIN) out.push(p);
  return out;
}

export interface DayContext {
  holidayName?: string | null;
  onLeave?: boolean;
  now: Date;
}

/**
 * Status rules (plan 3.7):
 * - Holiday or weekly off with a punch = Holiday duty (no grace/late rules, all worked time is overtime).
 * - Fixed shift: after start but within grace = Grace; after grace = Late; worked under half = Half day.
 * - Flexible shift: no late rules; under the required hours = Short hours; under half = Half day.
 * - No punch on a working day = Absent, once the day is over. Returns null while it is still too early to say.
 */
export function evaluateDay(s: Schedule, rawPunches: Date[], ctx: DayContext): DayResult | null {
  const punches = cleanPunches(rawPunches.filter((p) => p >= s.windowStart && p < s.windowEnd));
  const dayOver = ctx.now >= (s.end ?? s.windowEnd);
  const base: DayResult = {
    status: AttendanceStatus.ABSENT, shiftId: s.shiftId, shiftName: s.shiftName, scheduledStart: s.start, scheduledEnd: s.end,
    checkIn: null, checkOut: null, punchCount: punches.length, missingPunch: false,
    workMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, overtimeMinutes: 0, holidayName: ctx.holidayName ?? null,
  };
  if (punches.length) {
    base.checkIn = punches[0];
    base.checkOut = punches.length > 1 ? punches[punches.length - 1] : null;
    base.missingPunch = !base.checkOut && ctx.now >= s.windowEnd;
    if (base.checkOut) {
      const gross = mins(base.checkIn, base.checkOut);
      base.workMinutes = gross > s.breakMinutes ? gross - s.breakMinutes : gross;
    }
  }

  // leave covers working days; holidays and weekly off days keep their own status
  if (ctx.onLeave && !ctx.holidayName && !s.offDay) return { ...base, status: AttendanceStatus.ON_LEAVE };

  if (ctx.holidayName || s.offDay) {
    if (!punches.length) {
      if (ctx.now < s.windowStart) return null;
      return { ...base, status: ctx.holidayName ? AttendanceStatus.HOLIDAY : AttendanceStatus.WEEKLY_OFF };
    }
    return { ...base, status: AttendanceStatus.HOLIDAY_DUTY, overtimeMinutes: base.workMinutes };
  }

  if (!punches.length) return dayOver ? base : null;

  const threshold = s.overtimeAfterMinutes || s.requiredMinutes;
  const overtime = base.checkOut && threshold ? Math.max(0, base.workMinutes - threshold) : 0;
  const half = s.requiredMinutes / 2;

  if (s.type === 'FIXED' && s.start && s.end) {
    const late = Math.max(0, mins(s.start, base.checkIn!));
    const earlyOut = base.checkOut ? Math.max(0, mins(base.checkOut, s.end)) : 0;
    let status: AttendanceStatus = late === 0 ? AttendanceStatus.PRESENT : late <= s.graceMinutes ? AttendanceStatus.GRACE : AttendanceStatus.LATE;
    if (base.checkOut && base.workMinutes < half) status = AttendanceStatus.HALF_DAY;
    return { ...base, status, lateMinutes: late, earlyOutMinutes: earlyOut, overtimeMinutes: overtime };
  }

  let status: AttendanceStatus = AttendanceStatus.PRESENT;
  if (base.checkOut && s.requiredMinutes) {
    if (base.workMinutes < half) status = AttendanceStatus.HALF_DAY;
    else if (base.workMinutes < s.requiredMinutes) status = AttendanceStatus.SHORT_HOURS;
  }
  return { ...base, status, overtimeMinutes: overtime };
}
