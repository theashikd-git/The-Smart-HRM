import { Injectable } from '@nestjs/common';
import { AttendanceStatus, CorrectionStatus, LeaveStatus, Prisma, Role, RosterState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';
import { EmployeesService } from '../employees/employees.service';
import { AttendanceService } from '../attendance/attendance.service';
import { LeaveService } from '../leave/leave.service';
import { addDays, dateToYmd, ymdToDate } from '../common/tz';

const STAFF: Role[] = [Role.ADMIN, Role.HR];
const HOSPITAL_WIDE: Role[] = [Role.ADMIN, Role.HR, Role.DIRECTOR];

/** Statuses that mean the person turned up for duty. */
const PRESENT: AttendanceStatus[] = ['PRESENT', 'LATE', 'GRACE', 'HALF_DAY', 'SHORT_HOURS', 'HOLIDAY_DUTY'];
const OFF: AttendanceStatus[] = ['WEEKLY_OFF', 'HOLIDAY'];

const PERSON = {
  id: true,
  user: { select: { name: true, employeeId: true } },
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeSelect;

type Person = Prisma.EmployeeGetPayload<{ select: typeof PERSON }>;
const person = (e: Person) => ({
  id: e.id,
  name: e.user.name,
  employeeId: e.user.employeeId,
  department: e.department?.name ?? null,
  designation: e.designation?.name ?? null,
});

const num = (v: Prisma.Decimal | number | null | undefined) => (v == null ? 0 : Number(v));
const monthKey = (ymd: string) => ymd.slice(0, 7);
function lastDayOfMonth(month: string) {
  const d = ymdToDate(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return dateToYmd(d);
}
function monthsBack(today: string, n: number) {
  const out: string[] = [];
  const d = ymdToDate(`${monthKey(today)}-01`);
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(d);
    m.setUTCMonth(m.getUTCMonth() - i);
    out.push(dateToYmd(m).slice(0, 7));
  }
  return out;
}

/** Tallies one set of attendance rows into the dashboard buckets. */
function tally(rows: { status: AttendanceStatus }[]) {
  const t = { present: 0, late: 0, absent: 0, onLeave: 0, off: 0 };
  for (const r of rows) {
    if (PRESENT.includes(r.status)) t.present++;
    if (r.status === 'LATE') t.late++;
    if (r.status === 'ABSENT') t.absent++;
    if (r.status === 'ON_LEAVE') t.onLeave++;
    if (OFF.includes(r.status)) t.off++;
  }
  return t;
}

/**
 * Read-only figures for the dashboards. Every query is limited by EmployeesService.scope(),
 * so HR/Admin/Director see the hospital, Manager/Supervisor their department, Employees themselves.
 */
@Injectable()
export class DashboardService {
  constructor(
    private prisma: PrismaService,
    private employees: EmployeesService,
    private attendance: AttendanceService,
    private leave: LeaveService,
  ) {}

  private async tz() {
    const c = await this.prisma.company.findUnique({ where: { id: 1 }, select: { timeZone: true, name: true } });
    return { timeZone: c?.timeZone || process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', company: c?.name ?? 'Hospital' };
  }

  // ------------------------------------------------------------- overview

  /** Today at a glance, for HR/Admin/Director (hospital) and Manager/Supervisor (their department). */
  async overview(actor: AuthUser) {
    const scope = await this.employees.scope(actor);
    const active: Prisma.EmployeeWhereInput = { AND: [scope, { status: 'ACTIVE' }] };
    const today = await this.attendance.today();
    const { timeZone, company } = await this.tz();
    const d = ymdToDate(today);
    const wide = HOSPITAL_WIDE.includes(actor.role);

    const [people, todayRows, weekRows] = await Promise.all([
      this.prisma.employee.findMany({ where: active, select: PERSON, orderBy: { user: { name: 'asc' } } }),
      this.prisma.attendance.findMany({
        where: { date: d, employee: active },
        select: { employeeId: true, status: true, checkIn: true, checkOut: true, lateMinutes: true, shiftName: true },
      }),
      this.prisma.attendance.findMany({
        where: { date: { gte: ymdToDate(addDays(today, -6)), lte: d }, employee: active },
        select: { date: true, status: true },
      }),
    ]);
    const byId = new Map(people.map((p) => [p.id, p]));
    const t = tally(todayRows);

    const trend = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(today, i - 6);
      return { date: day, ...tally(weekRows.filter((r) => dateToYmd(r.date) === day)) };
    });

    const late = todayRows
      .filter((r) => r.status === 'LATE' || r.status === 'GRACE')
      .map((r) => ({ ...person(byId.get(r.employeeId)!), status: r.status, checkIn: r.checkIn, lateMinutes: r.lateMinutes, shift: r.shiftName }))
      .sort((a, b) => b.lateMinutes - a.lateMinutes);

    const leaveRows = await this.prisma.leaveRequest.findMany({
      where: { status: LeaveStatus.APPROVED, endDate: { gte: d }, startDate: { lte: ymdToDate(addDays(today, 30)) }, employee: active },
      select: { id: true, startDate: true, endDate: true, days: true, dayPart: true, employee: { select: PERSON }, leaveType: { select: { name: true } } },
      orderBy: { startDate: 'asc' },
    });
    const leaves = leaveRows.map((r) => ({
      ...person(r.employee), id: r.id, employeeRef: r.employee.id, leaveType: r.leaveType.name, startDate: dateToYmd(r.startDate), endDate: dateToYmd(r.endDate), days: num(r.days), dayPart: r.dayPart,
    }));

    // per department
    const depts = new Map<string, { id: number | null; name: string; employees: number; present: number; late: number; absent: number; onLeave: number; off: number }>();
    for (const p of people) {
      const k = p.department?.name ?? 'No department';
      if (!depts.has(k)) depts.set(k, { id: p.department?.id ?? null, name: k, employees: 0, present: 0, late: 0, absent: 0, onLeave: 0, off: 0 });
      depts.get(k)!.employees++;
    }
    for (const r of todayRows) {
      const k = byId.get(r.employeeId)?.department?.name ?? 'No department';
      const row = depts.get(k);
      if (!row) continue;
      const x = tally([r]);
      row.present += x.present; row.late += x.late; row.absent += x.absent; row.onLeave += x.onLeave; row.off += x.off;
    }

    // team today (Manager/Supervisor): everyone they lead with today's status
    const marked = new Map(todayRows.map((r) => [r.employeeId, r]));
    const team = wide
      ? null
      : people.map((p) => {
          const r = marked.get(p.id);
          return { ...person(p), status: r?.status ?? null, checkIn: r?.checkIn ?? null, checkOut: r?.checkOut ?? null, shift: r?.shiftName ?? null };
        });

    // latest device punches of the people in scope
    const userIds = (await this.prisma.employee.findMany({ where: active, select: { userId: true } })).map((e) => e.userId);
    const punches = await this.prisma.devicePunch.findMany({
      where: wide ? {} : { userId: { in: userIds } },
      orderBy: { punchTime: 'desc' },
      take: 15,
      select: { id: true, punchTime: true, deviceUserId: true, user: { select: { name: true, employeeId: true } }, device: { select: { name: true } } },
    });

    return {
      scope: wide ? 'hospital' : 'team',
      today,
      timeZone,
      company,
      totals: { employees: people.length, ...t, notMarked: Math.max(0, people.length - todayRows.length) },
      trend,
      late,
      onLeaveToday: leaves.filter((l) => l.startDate <= today),
      upcomingLeave: leaves.filter((l) => l.startDate > today).slice(0, 12),
      departments: [...depts.values()].sort((a, b) => a.name.localeCompare(b.name)),
      team,
      punches: punches.map((p) => ({ id: p.id, time: p.punchTime, name: p.user?.name ?? `Device user ${p.deviceUserId}`, employeeId: p.user?.employeeId ?? p.deviceUserId, device: p.device?.name ?? null })),
      pending: await this.pending(actor, active),
      devices: wide
        ? await this.prisma.device.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, location: true, status: true, isActive: true, lastSeenAt: true, lastSyncAt: true, lastError: true } })
        : null,
      recentActivity: STAFF.includes(actor.role)
        ? (await this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, action: true, entity: true, createdAt: true, user: { select: { name: true } } } }))
            .map((a) => ({ id: a.id, action: a.action, entity: a.entity, createdAt: a.createdAt, by: a.user?.name ?? 'System' }))
        : null,
    };
  }

  /** Things waiting for a decision, counted for what this person may decide or watch. */
  private async pending(actor: AuthUser, active: Prisma.EmployeeWhereInput) {
    const leave = actor.role === Role.DIRECTOR
      ? await this.prisma.leaveRequest.count({ where: { OR: [{ status: LeaveStatus.PENDING }, { status: LeaveStatus.APPROVED, cancelRequested: true }] } })
      : (await this.leave.list(actor, { scope: 'approvals' })).length;
    const corrections = await this.prisma.attendanceCorrection.count({
      where: { status: CorrectionStatus.PENDING, ...(HOSPITAL_WIDE.includes(actor.role) ? {} : { employee: active }) },
    });
    const roster = await this.prisma.rosterEntry.count({
      where: { state: { in: [RosterState.PENDING, RosterState.REMOVAL_PENDING] }, ...(HOSPITAL_WIDE.includes(actor.role) ? {} : { employee: active }) },
    });
    return { leave, corrections, roster, canDecide: STAFF.includes(actor.role) };
  }

  // ------------------------------------------------------------ analytics

  /** Trends for HR/Admin/Director: growth, headcount, leave use, late/absence, today's coverage. */
  async analytics(actor: AuthUser) {
    const scope = await this.employees.scope(actor);
    const today = await this.attendance.today();
    const months = monthsBack(today, 12);
    const firstDay = `${months[0]}-01`;

    const everyone = await this.prisma.employee.findMany({
      where: scope,
      select: { id: true, hiredDate: true, resignedDate: true, status: true, department: { select: { name: true } }, designation: { select: { name: true } }, employmentType: true },
    });
    const active = everyone.filter((e) => e.status === 'ACTIVE');

    const growth = months.map((m) => {
      const end = lastDayOfMonth(m);
      const hired = everyone.filter((e) => monthKey(dateToYmd(e.hiredDate)) === m).length;
      const left = everyone.filter((e) => e.resignedDate && monthKey(dateToYmd(e.resignedDate)) === m).length;
      const headcount = everyone.filter((e) => dateToYmd(e.hiredDate) <= end && (!e.resignedDate || dateToYmd(e.resignedDate) > end)).length;
      return { month: m, hired, left, headcount };
    });

    const count = (key: (e: (typeof active)[number]) => string) => {
      const m = new Map<string, number>();
      for (const e of active) m.set(key(e), (m.get(key(e)) ?? 0) + 1);
      return [...m.entries()].map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count);
    };

    // attendance by month and by department (last 6 months / last 30 days)
    const sixStart = `${months[6]}-01`;
    const att = await this.prisma.attendance.findMany({
      where: { date: { gte: ymdToDate(sixStart), lte: ymdToDate(today) }, employee: scope },
      select: { date: true, status: true, employee: { select: { department: { select: { name: true } } } } },
    });
    const monthly = months.slice(6).map((m) => {
      const rows = att.filter((r) => monthKey(dateToYmd(r.date)) === m);
      const t = tally(rows);
      const duty = t.present + t.absent;
      return { month: m, ...t, lateRate: duty ? t.late / duty : 0, absentRate: duty ? t.absent / duty : 0 };
    });
    const from30 = addDays(today, -29);
    const deptAtt = new Map<string, { present: number; late: number; absent: number }>();
    for (const r of att) {
      if (dateToYmd(r.date) < from30) continue;
      const k = r.employee.department?.name ?? 'No department';
      const x = deptAtt.get(k) ?? { present: 0, late: 0, absent: 0 };
      const t = tally([r]);
      x.present += t.present; x.late += t.late; x.absent += t.absent;
      deptAtt.set(k, x);
    }
    const punctuality = [...deptAtt.entries()]
      .map(([name, x]) => {
        const duty = x.present + x.absent;
        return { name, ...x, lateRate: duty ? x.late / duty : 0, absentRate: duty ? x.absent / duty : 0 };
      })
      .sort((a, b) => b.absentRate + b.lateRate - (a.absentRate + a.lateRate));

    // leave use this calendar year, by department and by type
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const leaves = await this.prisma.leaveRequest.findMany({
      where: { status: { in: [LeaveStatus.APPROVED, LeaveStatus.PENDING] }, startDate: { gte: ymdToDate(yearStart) }, employee: scope },
      select: { status: true, days: true, leaveType: { select: { name: true } }, employee: { select: { department: { select: { name: true } } } } },
    });
    const deptLeave = new Map<string, { approvedDays: number; pending: number }>();
    const typeLeave = new Map<string, number>();
    for (const r of leaves) {
      const k = r.employee.department?.name ?? 'No department';
      const x = deptLeave.get(k) ?? { approvedDays: 0, pending: 0 };
      if (r.status === LeaveStatus.APPROVED) {
        x.approvedDays += num(r.days);
        typeLeave.set(r.leaveType.name, (typeLeave.get(r.leaveType.name) ?? 0) + num(r.days));
      } else x.pending++;
      deptLeave.set(k, x);
    }
    const headByDept = new Map(count((e) => e.department?.name ?? 'No department').map((x) => [x.name, x.count]));
    const leaveByDepartment = [...new Set([...headByDept.keys(), ...deptLeave.keys()])]
      .map((name) => {
        const x = deptLeave.get(name) ?? { approvedDays: 0, pending: 0 };
        const employees = headByDept.get(name) ?? 0;
        return { name, employees, approvedDays: Math.round(x.approvedDays * 10) / 10, pending: x.pending, perEmployee: employees ? Math.round((x.approvedDays / employees) * 10) / 10 : 0 };
      })
      .sort((a, b) => b.approvedDays - a.approvedDays);

    // today's coverage per shift, from the processed attendance day
    const todayAtt = await this.prisma.attendance.findMany({
      where: { date: ymdToDate(today), employee: { AND: [scope, { status: 'ACTIVE' }] } },
      select: { status: true, shiftName: true },
    });
    const cov = new Map<string, { scheduled: number; present: number; late: number; absent: number; onLeave: number }>();
    let off = 0;
    for (const r of todayAtt) {
      if (OFF.includes(r.status)) { off++; continue; }
      const k = r.shiftName ?? 'No shift';
      const x = cov.get(k) ?? { scheduled: 0, present: 0, late: 0, absent: 0, onLeave: 0 };
      const t = tally([r]);
      x.scheduled++; x.present += t.present; x.late += t.late; x.absent += t.absent; x.onLeave += t.onLeave;
      cov.set(k, x);
    }

    return {
      today,
      since: firstDay,
      growth,
      byDesignation: count((e) => e.designation?.name ?? 'No designation'),
      byDepartment: count((e) => e.department?.name ?? 'No department'),
      byEmploymentType: count((e) => e.employmentType),
      monthly,
      punctuality,
      leaveYear: today.slice(0, 4),
      leaveByDepartment,
      leaveByType: [...typeLeave.entries()].map(([name, days]) => ({ name, days: Math.round(days * 10) / 10 })).sort((a, b) => b.days - a.days),
      coverage: { off, shifts: [...cov.entries()].map(([shift, x]) => ({ shift, ...x })).sort((a, b) => a.shift.localeCompare(b.shift)) },
    };
  }

  // ---------------------------------------------------------- my dashboard

  /** The signed-in person's own day, month, leave and upcoming duty. Empty profile for HR/Admin email accounts. */
  async me(actor: AuthUser) {
    const me = await this.prisma.employee.findUnique({
      where: { userId: actor.id },
      select: { ...PERSON, hiredDate: true, shift: { select: { name: true, startTime: true, endTime: true, weeklyOffDays: true } } },
    });
    const today = await this.attendance.today();
    const { timeZone } = await this.tz();
    const holidays = await this.prisma.holiday.findMany({
      where: { endDate: { gte: ymdToDate(today) } },
      orderBy: { startDate: 'asc' },
      take: 4,
      select: { id: true, name: true, startDate: true, endDate: true },
    });
    const upcomingHolidays = holidays.map((h) => ({ id: h.id, name: h.name, startDate: dateToYmd(h.startDate), endDate: dateToYmd(h.endDate) }));
    if (!me) return { today, timeZone, profile: null, upcomingHolidays };

    const monthStart = `${today.slice(0, 7)}-01`;
    const [todayRow, monthRows, roster, requests, balances] = await Promise.all([
      this.prisma.attendance.findUnique({
        where: { employeeId_date: { employeeId: me.id, date: ymdToDate(today) } },
        select: { status: true, checkIn: true, checkOut: true, lateMinutes: true, workMinutes: true, shiftName: true, scheduledStart: true, scheduledEnd: true },
      }),
      this.prisma.attendance.findMany({ where: { employeeId: me.id, date: { gte: ymdToDate(monthStart), lte: ymdToDate(today) } }, select: { status: true, lateMinutes: true, overtimeMinutes: true, workMinutes: true } }),
      this.prisma.rosterEntry.findMany({
        where: { employeeId: me.id, date: { gte: ymdToDate(today), lte: ymdToDate(addDays(today, 6)) } },
        select: { date: true, isOff: true, state: true, prevExists: true, prevIsOff: true, prevShiftId: true, shift: { select: { id: true, name: true, startTime: true, endTime: true } } },
      }),
      this.prisma.leaveRequest.findMany({
        where: { employeeId: me.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, startDate: true, endDate: true, days: true, status: true, cancelRequested: true, leaveType: { select: { name: true } } },
      }),
      this.leave.balances(actor).catch(() => null),
    ]);

    const prevIds = roster.filter((r) => r.state === 'PENDING' && r.prevShiftId).map((r) => r.prevShiftId!);
    const prevShifts = new Map((await this.prisma.shift.findMany({ where: { id: { in: prevIds } }, select: { id: true, name: true, startTime: true, endTime: true } })).map((s) => [s.id, s]));
    const byDay = new Map(roster.map((r) => [dateToYmd(r.date), r]));
    const week = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(today, i);
      const r = byDay.get(day);
      if (r && !(r.state === 'PENDING' && !r.prevExists)) {
        const pending = r.state === 'PENDING';
        const off = pending ? r.prevIsOff : r.isOff;
        const s = pending ? (r.prevShiftId ? prevShifts.get(r.prevShiftId) ?? null : null) : r.shift;
        return { date: day, source: 'roster' as const, off, shift: off ? null : s };
      }
      const wd = ymdToDate(day).getUTCDay();
      const off = !!me.shift && me.shift.weeklyOffDays.includes(wd);
      return { date: day, source: 'default' as const, off, shift: off || !me.shift ? null : { name: me.shift.name, startTime: me.shift.startTime, endTime: me.shift.endTime } };
    });

    const t = tally(monthRows);
    return {
      today,
      timeZone,
      profile: { ...person(me), hiredDate: dateToYmd(me.hiredDate), defaultShift: me.shift?.name ?? null },
      todayAttendance: todayRow,
      month: {
        ...t,
        grace: monthRows.filter((r) => r.status === 'GRACE').length,
        lateMinutes: monthRows.reduce((s, r) => s + r.lateMinutes, 0),
        overtimeMinutes: monthRows.reduce((s, r) => s + r.overtimeMinutes, 0),
        workMinutes: monthRows.reduce((s, r) => s + r.workMinutes, 0),
      },
      week,
      balances: balances?.types.filter((b) => b.eligible) ?? [],
      balancePeriod: balances ? { start: balances.periodStart, end: balances.periodEnd } : null,
      requests: requests.map((r) => ({ id: r.id, leaveType: r.leaveType.name, startDate: dateToYmd(r.startDate), endDate: dateToYmd(r.endDate), days: num(r.days), status: r.status, cancelRequested: r.cancelRequested })),
      upcomingHolidays,
    };
  }
}
