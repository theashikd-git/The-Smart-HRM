import { BadRequestException, Injectable } from '@nestjs/common';
import { AttendanceStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';
import { EmployeesService } from '../employees/employees.service';
import { addDays, dateToYmd, daysBetween, resolveTz, ymdToDate, zonedTime } from '../common/tz';
import { AuditQuery, EmployeeReportQuery, LeaveReportQuery, RangeQuery } from './dto';

/** Longest period one report covers. */
const MAX_DAYS = 366;
/** Most rows one report returns; the response says when it was cut off. */
const MAX_ROWS = 5000;

const PERSON = {
  id: true,
  user: { select: { name: true, employeeId: true } },
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeSelect;

const PRESENT: AttendanceStatus[] = ['PRESENT', 'LATE', 'GRACE', 'HALF_DAY', 'SHORT_HOURS', 'HOLIDAY_DUTY'];

/**
 * Reports & Activity Log (plan 8.9). Everything is read-only. Reports go through
 * EmployeesService.scope(), so a Manager or Supervisor given reports.view only sees
 * their own department and a Supervisor never sees a Manager.
 */
@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService, private people: EmployeesService) {}

  private async header() {
    const c = await this.prisma.company.findUnique({ where: { id: 1 } });
    return {
      timeZone: resolveTz(c?.timeZone),
      letterhead: { name: c?.name ?? 'Hospital', address: c?.address ?? null, phone: c?.phone ?? null, email: c?.email ?? null },
      generatedAt: new Date().toISOString(),
    };
  }

  private checkRange(from: string, to: string) {
    if (from > to) throw new BadRequestException('The start date is after the end date');
    if (daysBetween(from, to) + 1 > MAX_DAYS) throw new BadRequestException(`Choose at most ${MAX_DAYS} days`);
  }

  private async who(actor: AuthUser, f: { departmentId?: number; q?: string }): Promise<Prisma.EmployeeWhereInput> {
    const and: Prisma.EmployeeWhereInput[] = [await this.people.scope(actor)];
    if (f.departmentId) and.push({ departmentId: f.departmentId });
    if (f.q) and.push({ user: { OR: [{ name: { contains: f.q, mode: 'insensitive' } }, { employeeId: { contains: f.q } }] } });
    return { AND: and };
  }

  // ------------------------------------------------------------ attendance

  /** Per-employee attendance totals for any period up to a year. */
  async attendance(actor: AuthUser, q: RangeQuery) {
    this.checkRange(q.from, q.to);
    const from = ymdToDate(q.from);
    const to = ymdToDate(q.to);
    const emps = await this.prisma.employee.findMany({
      where: { AND: [await this.who(actor, q), { hiredDate: { lte: to } }, { OR: [{ status: 'ACTIVE' }, { resignedDate: { gte: from } }] }] },
      select: PERSON,
      orderBy: { user: { employeeId: 'asc' } },
      take: MAX_ROWS + 1,
    });
    const truncated = emps.length > MAX_ROWS;
    emps.splice(MAX_ROWS);
    const ids = emps.map((e) => e.id);
    const inRange = { employeeId: { in: ids }, date: { gte: from, lte: to } };
    const [grouped, missing, policy] = await Promise.all([
      this.prisma.attendance.groupBy({
        by: ['employeeId', 'status'],
        where: inRange,
        _count: { _all: true },
        _sum: { workMinutes: true, overtimeMinutes: true, lateMinutes: true, earlyOutMinutes: true },
      }),
      this.prisma.attendance.groupBy({ by: ['employeeId'], where: { ...inRange, missingPunch: true }, _count: { _all: true } }),
      this.prisma.policyAbsence.groupBy({ by: ['employeeId'], where: inRange, _count: { _all: true } }),
    ]);
    const rows = emps.map((e) => {
      const mine = grouped.filter((g) => g.employeeId === e.id);
      const count = (s: AttendanceStatus) => mine.find((g) => g.status === s)?._count._all ?? 0;
      const sum = (k: 'workMinutes' | 'overtimeMinutes' | 'lateMinutes' | 'earlyOutMinutes') => mine.reduce((n, g) => n + (g._sum[k] ?? 0), 0);
      return {
        employee: e,
        present: PRESENT.reduce((n, s) => n + count(s), 0),
        late: count('LATE'),
        grace: count('GRACE'),
        halfDay: count('HALF_DAY'),
        absent: count('ABSENT'),
        policyAbsent: policy.find((p) => p.employeeId === e.id)?._count._all ?? 0,
        onLeave: count('ON_LEAVE'),
        holiday: count('HOLIDAY'),
        holidayDuty: count('HOLIDAY_DUTY'),
        weeklyOff: count('WEEKLY_OFF'),
        missingPunch: missing.find((m) => m.employeeId === e.id)?._count._all ?? 0,
        workMinutes: sum('workMinutes'),
        lateMinutes: sum('lateMinutes'),
        earlyOutMinutes: sum('earlyOutMinutes'),
        overtimeMinutes: sum('overtimeMinutes'),
      };
    });
    const keys = ['present', 'late', 'grace', 'halfDay', 'absent', 'policyAbsent', 'onLeave', 'holiday', 'holidayDuty', 'weeklyOff', 'missingPunch', 'workMinutes', 'lateMinutes', 'earlyOutMinutes', 'overtimeMinutes'] as const;
    const totals = Object.fromEntries(keys.map((k) => [k, rows.reduce((n, r) => n + r[k], 0)]));
    return { ...(await this.header()), from: q.from, to: q.to, days: daysBetween(q.from, q.to) + 1, truncated, maxRows: MAX_ROWS, totals, rows };
  }

  // ------------------------------------------------------------ leave

  /** Leave requests that touch the period, with totals per leave type. */
  async leave(actor: AuthUser, q: LeaveReportQuery) {
    this.checkRange(q.from, q.to);
    const where: Prisma.LeaveRequestWhereInput = {
      startDate: { lte: ymdToDate(q.to) },
      endDate: { gte: ymdToDate(q.from) },
      employee: await this.who(actor, q),
      ...(q.status ? { status: q.status } : {}),
      ...(q.leaveTypeId ? { leaveTypeId: q.leaveTypeId } : {}),
    };
    const rows = await this.prisma.leaveRequest.findMany({
      where,
      select: {
        id: true, startDate: true, endDate: true, dayPart: true, days: true, reason: true, status: true, createdAt: true, decidedAt: true,
        leaveType: { select: { id: true, name: true, isPaid: true } },
        employee: { select: PERSON },
      },
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      take: MAX_ROWS + 1,
    });
    const truncated = rows.length > MAX_ROWS;
    rows.splice(MAX_ROWS);
    const byType = new Map<string, { leaveType: string; isPaid: boolean; requests: number; approvedDays: number; pendingDays: number; people: Set<number> }>();
    for (const r of rows) {
      const t = byType.get(r.leaveType.name) ?? { leaveType: r.leaveType.name, isPaid: r.leaveType.isPaid, requests: 0, approvedDays: 0, pendingDays: 0, people: new Set<number>() };
      t.requests++;
      if (r.status === 'APPROVED') t.approvedDays += Number(r.days);
      if (r.status === 'PENDING') t.pendingDays += Number(r.days);
      t.people.add(r.employee.id);
      byType.set(r.leaveType.name, t);
    }
    const summary = [...byType.values()]
      .map(({ people, ...t }) => ({ ...t, employees: people.size }))
      .sort((a, b) => a.leaveType.localeCompare(b.leaveType));
    return {
      ...(await this.header()),
      from: q.from,
      to: q.to,
      truncated,
      maxRows: MAX_ROWS,
      summary,
      rows: rows.map((r) => ({ ...r, days: Number(r.days), startDate: dateToYmd(r.startDate), endDate: dateToYmd(r.endDate) })),
    };
  }

  // ------------------------------------------------------------ employees

  /**
   * Staff list with headcount per department, and who joined or left in the period.
   * The Status filter narrows the list only: the headcount always counts active and resigned
   * staff, so "Left in period" is right even while the list shows active staff.
   */
  async employees(actor: AuthUser, q: EmployeeReportQuery) {
    if (q.from && q.to) this.checkRange(q.from, q.to);
    const base = await this.who(actor, q);
    const all = await this.prisma.employee.findMany({
      where: base,
      select: {
        ...PERSON,
        user: { select: { name: true, employeeId: true, role: true, isActive: true } },
        shift: { select: { name: true } },
        employmentType: true, leaveCategory: true, hiredDate: true, status: true, resignedDate: true, phone: true,
      },
      orderBy: { user: { employeeId: 'asc' } },
      take: MAX_ROWS + 1,
    });
    const truncated = all.length > MAX_ROWS;
    all.splice(MAX_ROWS);
    const rows = q.status ? all.filter((e) => e.status === q.status) : all;
    const inPeriod = (d: Date | null) => !!d && (!q.from || dateToYmd(d) >= q.from) && (!q.to || dateToYmd(d) <= q.to);
    const depts = new Map<string, { department: string; active: number; resigned: number; joined: number; left: number }>();
    for (const e of all) {
      const name = e.department?.name ?? 'No department';
      const d = depts.get(name) ?? { department: name, active: 0, resigned: 0, joined: 0, left: 0 };
      if (e.status === 'ACTIVE') d.active++;
      else d.resigned++;
      if ((q.from || q.to) && inPeriod(e.hiredDate)) d.joined++;
      if ((q.from || q.to) && e.status === 'RESIGNED' && inPeriod(e.resignedDate)) d.left++;
      depts.set(name, d);
    }
    const summary = [...depts.values()].sort((a, b) => a.department.localeCompare(b.department));
    return {
      ...(await this.header()),
      from: q.from ?? null,
      to: q.to ?? null,
      truncated,
      maxRows: MAX_ROWS,
      summary,
      rows: rows.map((e) => ({
        id: e.id,
        employeeId: e.user.employeeId,
        name: e.user.name,
        role: e.user.role,
        department: e.department?.name ?? null,
        designation: e.designation?.name ?? null,
        shift: e.shift?.name ?? null,
        employmentType: e.employmentType,
        leaveCategory: e.leaveCategory,
        hiredDate: dateToYmd(e.hiredDate),
        status: e.status,
        resignedDate: e.resignedDate ? dateToYmd(e.resignedDate) : null,
        phone: e.phone,
      })),
    };
  }

  // ------------------------------------------------------------ activity log

  async audit(q: AuditQuery) {
    if (q.from && q.to && q.from > q.to) throw new BadRequestException('The start date is after the end date');
    const pageSize = q.pageSize ?? 50;
    const page = q.page ?? 1;
    const { timeZone } = await this.header();
    // From/To are the hospital's own calendar days
    const created: Prisma.DateTimeFilter = {};
    if (q.from) created.gte = zonedTime(q.from, '00:00', timeZone);
    if (q.to) created.lt = zonedTime(addDays(q.to, 1), '00:00', timeZone);
    const where: Prisma.AuditLogWhereInput = {
      ...(q.from || q.to ? { createdAt: created } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.q
        ? {
            OR: [
              { user: { name: { contains: q.q, mode: 'insensitive' } } },
              { user: { email: { contains: q.q, mode: 'insensitive' } } },
              { user: { employeeId: { contains: q.q } } },
              { entity: { contains: q.q, mode: 'insensitive' } },
              { action: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        include: { user: { select: { name: true, role: true, email: true, employeeId: true } } },
        orderBy: { id: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { timeZone, page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)), rows };
  }

  async auditActions() {
    const r = await this.prisma.auditLog.groupBy({ by: ['action'], _count: { _all: true }, orderBy: { action: 'asc' } });
    return r.map((a) => ({ action: a.action, count: a._count._all }));
  }
}
