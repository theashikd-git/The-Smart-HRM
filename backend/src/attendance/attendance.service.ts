import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { AttendanceStatus, CorrectionStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/current-user.decorator';
import { AppEvents } from '../events/app-events';
import { HolidaysService } from '../holidays/holidays.service';
import { EmployeesService } from '../employees/employees.service';
import { addDays, dateToYmd, daysBetween, eachDay, localYmd, resolveTz, ymdToDate, zonedTime } from '../common/tz';
import { CompanyRule, evaluateDay, RosterDuty, scheduleFor, ShiftRule } from './engine';
import { AbsenceResult, countArrivals, pickPolicy } from './policy-engine';
import { CreateCorrectionDto, ListAttendanceQuery, MonthlyQuery, RecalculateDto } from './dto';

const STAFF: Role[] = [Role.ADMIN, Role.HR];
const MAX_LIST_DAYS = 93;
/** Most day records (and, separately, policy absences) one attendance list returns. */
const MAX_LIST_ROWS = 2000;
const MAX_RECALC_DAYS = 366;
const EMPLOYEE_SELECT = {
  id: true,
  user: { select: { name: true, employeeId: true } },
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeSelect;

const envNum = (k: string, d: number) => {
  const n = Number(process.env[k]);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

/**
 * Turns punches into daily attendance and answers the attendance screens.
 * Processing runs on a timer, after every punch sync, after holiday changes, and on "Recalculate".
 * Days changed by an approved correction (isManual) are never overwritten.
 */
@Injectable()
export class AttendanceService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AttendanceService.name);
  private timer?: NodeJS.Timeout;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private holidays: HolidaysService,
    private employees: EmployeesService,
    events: AppEvents,
  ) {
    events.on('punches.added', (e) => this.onPunches(e.punches));
    events.on('holidays.changed', (e) => this.serial(() => this.processRange(e.from, e.to)));
    events.on('leave.changed', (e) => this.serial(() => this.processRange(e.from, e.to, [e.employeeId])));
    events.on('roster.changed', (e) => this.serial(() => this.processRange(e.from, e.to, e.employeeIds)));
  }

  onApplicationBootstrap() {
    if (process.env.ATTENDANCE_SCHEDULER === 'off') return;
    const every = envNum('ATTENDANCE_PROCESS_MINUTES', 10);
    // catch up on the last week (absences while the server was off), then keep today and yesterday fresh
    this.serial(async () => {
      const today = await this.today();
      await this.processRange(addDays(today, -7), today);
    }).catch((e) => this.logger.warn(`Startup processing failed: ${e.message}`));
    if (every > 0) {
      this.timer = setInterval(() => {
        this.serial(async () => {
          const today = await this.today();
          await this.processRange(addDays(today, -1), today);
        }).catch((e) => this.logger.warn(`Scheduled processing failed: ${e.message}`));
      }, every * 60_000);
      this.timer.unref();
    }
    this.logger.log(`Attendance processing every ${every || 'off'} min.`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** One processing run at a time, so two runs never fight over the same days. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async company() {
    const c = await this.prisma.company.findUnique({ where: { id: 1 } });
    const rule: CompanyRule = { officeStart: c?.officeStart ?? null, officeEnd: c?.officeEnd ?? null, workingDays: c?.workingDays ?? [] };
    return {
      rule, tz: resolveTz(c?.timeZone), name: c?.name ?? 'Hospital',
      letterhead: { name: c?.name ?? 'Hospital', address: c?.address ?? null, phone: c?.phone ?? null, email: c?.email ?? null },
    };
  }

  /**
   * The roster duty in effect per "employeeId:date". A pending change is not in effect yet:
   * the value it would replace (prev*) counts until HR/Admin approves it.
   */
  async rosterDuties(employeeIds: number[], from: string, to: string) {
    const rows = await this.prisma.rosterEntry.findMany({
      where: { employeeId: { in: employeeIds }, date: { gte: ymdToDate(from), lte: ymdToDate(to) } },
    });
    const ids = new Set<number>();
    for (const r of rows) {
      if (r.shiftId) ids.add(r.shiftId);
      if (r.prevShiftId) ids.add(r.prevShiftId);
    }
    const shifts = new Map<number, ShiftRule>((await this.prisma.shift.findMany({ where: { id: { in: [...ids] } } })).map((s) => [s.id, s]));
    const out = new Map<string, RosterDuty>();
    for (const r of rows) {
      const pending = r.state === 'PENDING';
      if (pending && !r.prevExists) continue;
      const shiftId = pending ? r.prevShiftId : r.shiftId;
      const off = pending ? r.prevIsOff : r.isOff;
      out.set(`${r.employeeId}:${dateToYmd(r.date)}`, { off, shift: shiftId ? shifts.get(shiftId) ?? null : null });
    }
    return out;
  }

  async today() {
    return localYmd(new Date(), (await this.company()).tz);
  }

  // ---------------------------------------------------------------- processing

  private async onPunches(punches: { userId: number | null; punchTime: Date }[]) {
    const userIds = [...new Set(punches.map((p) => p.userId).filter((x): x is number => !!x))];
    if (!userIds.length) return;
    const { tz } = await this.company();
    const days = punches.map((p) => localYmd(p.punchTime, tz)).sort();
    const emps = await this.prisma.employee.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
    // the day before too: a night shift's check-out belongs to the previous date
    await this.serial(() => this.processRange(addDays(days[0], -1), days[days.length - 1], emps.map((e) => e.id)));
  }

  /** Rebuild daily records for a date range (inclusive), for everyone or some employees. Returns days written. */
  async processRange(from: string, to: string, employeeIds?: number[]) {
    const now = new Date();
    const { rule, tz } = await this.company();
    const today = localYmd(now, tz);
    if (to > today) to = today;
    if (from > to) return 0;

    const emps = await this.prisma.employee.findMany({
      where: {
        ...(employeeIds ? { id: { in: employeeIds } } : {}),
        hiredDate: { lte: ymdToDate(to) },
        OR: [{ status: 'ACTIVE' }, { resignedDate: { gte: ymdToDate(from) } }],
      },
      include: { shift: true },
    });
    if (!emps.length) return 0;

    const holidays = await this.holidays.datesBetween(from, to);
    const punches = await this.prisma.devicePunch.findMany({
      where: {
        userId: { in: emps.map((e) => e.userId) },
        punchTime: { gte: zonedTime(addDays(from, -1), '00:00', tz), lt: zonedTime(addDays(to, 2), '00:00', tz) },
      },
      select: { userId: true, punchTime: true },
    });
    const byUser = new Map<number, Date[]>();
    for (const p of punches) {
      if (!byUser.has(p.userId!)) byUser.set(p.userId!, []);
      byUser.get(p.userId!)!.push(p.punchTime);
    }
    const locked = new Set(
      (await this.prisma.attendance.findMany({
        where: { employeeId: { in: emps.map((e) => e.id) }, date: { gte: ymdToDate(from), lte: ymdToDate(to) }, isManual: true },
        select: { employeeId: true, date: true },
      })).map((a) => `${a.employeeId}:${dateToYmd(a.date)}`),
    );

    // approved full-day leave shows as On leave
    const leave = await this.prisma.leaveRequest.findMany({
      where: { employeeId: { in: emps.map((e) => e.id) }, status: 'APPROVED', dayPart: 'FULL', startDate: { lte: ymdToDate(to) }, endDate: { gte: ymdToDate(from) } },
      select: { employeeId: true, startDate: true, endDate: true },
    });
    const onLeave = new Set<string>();
    for (const l of leave) for (const d of eachDay(dateToYmd(l.startDate), dateToYmd(l.endDate))) onLeave.add(`${l.employeeId}:${d}`);

    const roster = await this.rosterDuties(emps.map((e) => e.id), from, to);

    const rows: Prisma.AttendanceCreateManyInput[] = [];
    for (const e of emps) {
      const hired = dateToYmd(e.hiredDate);
      const last = e.status === 'RESIGNED' && e.resignedDate ? dateToYmd(e.resignedDate) : to;
      const mine = byUser.get(e.userId) ?? [];
      for (const d of eachDay(from > hired ? from : hired, last < to ? last : to)) {
        if (locked.has(`${e.id}:${d}`)) continue;
        const r = evaluateDay(scheduleFor(d, e.shift, roster.get(`${e.id}:${d}`), rule, tz), mine, { holidayName: holidays.get(d) ?? null, onLeave: onLeave.has(`${e.id}:${d}`), now });
        if (r) rows.push({ employeeId: e.id, date: ymdToDate(d), ...r });
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.attendance.deleteMany({
        where: { employeeId: { in: emps.map((e) => e.id) }, date: { gte: ymdToDate(from), lte: ymdToDate(to) }, isManual: false },
      });
      for (let i = 0; i < rows.length; i += 2000) await tx.attendance.createMany({ data: rows.slice(i, i + 2000), skipDuplicates: true });
    }, { timeout: 120_000 });
    await this.applyPolicies(from, emps.map((e) => e.id));
    return rows.length;
  }

  /**
   * Grace/late policies -> policy absent days, from a date onwards (earlier ones are never touched).
   * Counting starts at each policy version's effective date, so the result is the same however often it runs.
   */
  async applyPolicies(from: string, employeeIds?: number[]) {
    const policies = await this.prisma.attendancePolicy.findMany({ where: { isActive: true } });
    const emps = await this.prisma.employee.findMany({
      where: employeeIds ? { id: { in: employeeIds } } : {},
      select: { id: true, departmentId: true, designationId: true, policyExempt: true, policyExemptUntil: true },
    });
    if (!emps.length) return 0;
    const rows: Prisma.PolicyAbsenceCreateManyInput[] = [];
    if (policies.length) {
      const earliest = policies.reduce((m, p) => (p.effectiveFrom < m ? p.effectiveFrom : m), policies[0].effectiveFrom);
      const arrivals = await this.prisma.attendance.findMany({
        where: { employeeId: { in: emps.map((e) => e.id) }, date: { gte: earliest }, status: { in: [AttendanceStatus.GRACE, AttendanceStatus.LATE] } },
        select: { employeeId: true, date: true, status: true },
        orderBy: { date: 'asc' },
      });
      const byEmp = new Map<number, typeof arrivals>();
      for (const a of arrivals) {
        if (!byEmp.has(a.employeeId)) byEmp.set(a.employeeId, []);
        byEmp.get(a.employeeId)!.push(a);
      }
      for (const e of emps) {
        const groups = new Map<number, string[]>();
        for (const a of byEmp.get(e.id) ?? []) {
          const d = dateToYmd(a.date);
          // exempt people still show Grace/Late but never get policy absent days
          if (e.policyExempt && (!e.policyExemptUntil || d <= dateToYmd(e.policyExemptUntil))) continue;
          const p = pickPolicy(policies, a.status === AttendanceStatus.GRACE ? 'GRACE' : 'LATE', e, d);
          if (!p) continue;
          if (!groups.has(p.id)) groups.set(p.id, []);
          groups.get(p.id)!.push(d);
        }
        for (const [policyId, dates] of groups) {
          const p = policies.find((x) => x.id === policyId)!;
          countArrivals(p, dates)
            .filter((r: AbsenceResult) => r.date >= from)
            .forEach((r) => rows.push({ employeeId: e.id, policyId, kind: p.kind, date: ymdToDate(r.date), arrivalDates: r.arrivals.map(ymdToDate) }));
        }
      }
    }
    await this.prisma.$transaction([
      this.prisma.policyAbsence.deleteMany({ where: { employeeId: { in: emps.map((e) => e.id) }, date: { gte: ymdToDate(from) } } }),
      this.prisma.policyAbsence.createMany({ data: rows, skipDuplicates: true }),
    ]);
    return rows.length;
  }

  async recalculate(dto: RecalculateDto, actor: AuthUser, ip?: string) {
    const today = await this.today();
    const to = dto.to && dto.to < today ? dto.to : today;
    if (dto.from > to) throw new BadRequestException('The start date is after the end date (or in the future)');
    if (daysBetween(dto.from, to) + 1 > MAX_RECALC_DAYS) throw new BadRequestException(`Recalculate at most ${MAX_RECALC_DAYS} days at a time`);
    if (dto.employeeId && !(await this.prisma.employee.findUnique({ where: { id: dto.employeeId } }))) throw new NotFoundException('Employee not found');
    const days = await this.serial(() => this.processRange(dto.from, to, dto.employeeId ? [dto.employeeId] : undefined));
    await this.audit.log({ userId: actor.id, action: 'ATTENDANCE_RECALCULATED', entity: 'Attendance', ip, details: { from: dto.from, to, employeeId: dto.employeeId ?? null, days } });
    return { message: `Recalculated ${dto.from} to ${to}: ${days} day record(s). Corrected days were left as they are.`, days };
  }

  // ------------------------------------------------------------------- queries

  private async employeeWhere(actor: AuthUser, f: { departmentId?: number; employeeId?: number; q?: string }): Promise<Prisma.EmployeeWhereInput> {
    const and: Prisma.EmployeeWhereInput[] = [await this.employees.scope(actor)];
    if (f.departmentId) and.push({ departmentId: f.departmentId });
    if (f.employeeId) and.push({ id: f.employeeId });
    if (f.q) and.push({ user: { OR: [{ name: { contains: f.q, mode: 'insensitive' } }, { employeeId: { contains: f.q } }] } });
    return { AND: and };
  }

  async list(actor: AuthUser, q: ListAttendanceQuery) {
    if (q.from > q.to) throw new BadRequestException('The start date is after the end date');
    if (daysBetween(q.from, q.to) + 1 > MAX_LIST_DAYS) throw new BadRequestException(`Choose at most ${MAX_LIST_DAYS} days`);
    const where: Prisma.AttendanceWhereInput = {
      date: { gte: ymdToDate(q.from), lte: ymdToDate(q.to) },
      employee: await this.employeeWhere(actor, q),
      ...(q.status ? { status: q.status } : {}),
    };
    if (q.view === 'late') where.status = AttendanceStatus.LATE;
    if (q.view === 'absent') where.status = AttendanceStatus.ABSENT;
    if (q.view === 'overtime') where.overtimeMinutes = { gt: 0 };
    if (q.view === 'missing') where.missingPunch = true;
    if (q.view === 'early') where.earlyOutMinutes = { gt: 0 };
    const [rows, counts] = await Promise.all([
      this.prisma.attendance.findMany({
        where,
        include: { employee: { select: EMPLOYEE_SELECT } },
        orderBy: [{ date: 'desc' }, { employee: { user: { employeeId: 'asc' } } }],
        take: MAX_LIST_ROWS + 1, // one extra row tells us the list was cut off
      }),
      this.prisma.attendance.groupBy({ by: ['status'], where, _count: { _all: true } }),
    ]);
    const { tz, name, letterhead } = await this.company();
    // policy absent days are separate records; they show on the full report and the Absent view
    const withPolicy = (!q.view || q.view === 'all' || q.view === 'absent') && !q.status;
    const policyAbsences = withPolicy
      ? await this.prisma.policyAbsence.findMany({
          where: { date: { gte: ymdToDate(q.from), lte: ymdToDate(q.to) }, employee: where.employee },
          include: { employee: { select: EMPLOYEE_SELECT }, policy: { select: { name: true } } },
          orderBy: [{ date: 'desc' }],
          take: MAX_LIST_ROWS + 1,
        })
      : [];
    // Say when a list was cut off, so the screen and the PDF can warn instead of hiding it.
    const truncated = rows.length > MAX_LIST_ROWS || policyAbsences.length > MAX_LIST_ROWS;
    rows.splice(MAX_LIST_ROWS);
    policyAbsences.splice(MAX_LIST_ROWS);
    return {
      timeZone: tz,
      company: name,
      letterhead,
      truncated,
      maxRows: MAX_LIST_ROWS,
      totals: { ...Object.fromEntries(counts.map((c) => [c.status, c._count._all])), ...(policyAbsences.length ? { POLICY_ABSENT: policyAbsences.length } : {}) },
      policyAbsences: policyAbsences.map((a) => ({ ...a, date: dateToYmd(a.date), arrivalDates: a.arrivalDates.map(dateToYmd) })),
      rows: rows.map((r) => ({ ...r, date: dateToYmd(r.date) })),
    };
  }

  async monthly(actor: AuthUser, q: MonthlyQuery) {
    const from = `${q.month}-01`;
    const to = addDays(`${addDays(from, 32).slice(0, 7)}-01`, -1);
    const emps = await this.prisma.employee.findMany({
      where: {
        AND: [await this.employeeWhere(actor, q), { hiredDate: { lte: ymdToDate(to) } }, { OR: [{ status: 'ACTIVE' }, { resignedDate: { gte: ymdToDate(from) } }] }],
      },
      select: EMPLOYEE_SELECT,
      orderBy: { user: { employeeId: 'asc' } },
    });
    const grouped = await this.prisma.attendance.groupBy({
      by: ['employeeId', 'status'],
      where: { employeeId: { in: emps.map((e) => e.id) }, date: { gte: ymdToDate(from), lte: ymdToDate(to) } },
      _count: { _all: true },
      _sum: { workMinutes: true, overtimeMinutes: true, lateMinutes: true, earlyOutMinutes: true },
    });
    const missing = await this.prisma.attendance.groupBy({
      by: ['employeeId'],
      where: { employeeId: { in: emps.map((e) => e.id) }, date: { gte: ymdToDate(from), lte: ymdToDate(to) }, missingPunch: true },
      _count: { _all: true },
    });
    const policy = await this.prisma.policyAbsence.groupBy({
      by: ['employeeId'],
      where: { employeeId: { in: emps.map((e) => e.id) }, date: { gte: ymdToDate(from), lte: ymdToDate(to) } },
      _count: { _all: true },
    });
    const rows = emps.map((e) => {
      const mine = grouped.filter((g) => g.employeeId === e.id);
      const sum = (k: 'workMinutes' | 'overtimeMinutes' | 'lateMinutes' | 'earlyOutMinutes') => mine.reduce((n, g) => n + (g._sum[k] ?? 0), 0);
      return {
        employee: e,
        counts: Object.fromEntries(mine.map((g) => [g.status, g._count._all])) as Partial<Record<AttendanceStatus, number>>,
        workMinutes: sum('workMinutes'),
        overtimeMinutes: sum('overtimeMinutes'),
        lateMinutes: sum('lateMinutes'),
        earlyOutMinutes: sum('earlyOutMinutes'),
        missingPunch: missing.find((m) => m.employeeId === e.id)?._count._all ?? 0,
        policyAbsent: policy.find((m) => m.employeeId === e.id)?._count._all ?? 0,
      };
    });
    return { month: q.month, from, to, days: daysBetween(from, to) + 1, rows };
  }

  private async visibleEmployee(actor: AuthUser, id: number) {
    const e = await this.prisma.employee.findFirst({
      where: { AND: [{ id }, await this.employees.scope(actor)] },
      include: { shift: true, user: { select: { name: true, employeeId: true } } },
    });
    if (!e) throw new NotFoundException('Employee not found');
    return e;
  }

  /** One day for one employee: the record, the raw punches around it and any corrections. */
  async day(actor: AuthUser, employeeId: number, date: string) {
    const e = await this.visibleEmployee(actor, employeeId);
    const { rule, tz } = await this.company();
    const duty = (await this.rosterDuties([e.id], date, date)).get(`${e.id}:${date}`);
    const s = scheduleFor(date, e.shift, duty, rule, tz);
    const [record, punches, corrections, policyAbsences] = await Promise.all([
      this.prisma.attendance.findUnique({ where: { employeeId_date: { employeeId, date: ymdToDate(date) } } }),
      this.prisma.devicePunch.findMany({
        where: { userId: e.userId, punchTime: { gte: s.windowStart, lt: s.windowEnd } },
        include: { device: { select: { name: true } } },
        orderBy: { punchTime: 'asc' },
      }),
      this.prisma.attendanceCorrection.findMany({ where: { employeeId, date: ymdToDate(date) }, orderBy: { createdAt: 'desc' } }),
      this.prisma.policyAbsence.findMany({
        where: { employeeId, OR: [{ date: ymdToDate(date) }, { arrivalDates: { has: ymdToDate(date) } }] },
        include: { policy: { select: { name: true } } },
      }),
    ]);
    return {
      employee: { id: e.id, name: e.user.name, employeeId: e.user.employeeId },
      date,
      timeZone: tz,
      record: record && { ...record, date },
      punches: punches.map((p) => ({ id: p.id, punchTime: p.punchTime, source: p.source, device: p.device?.name ?? null })),
      corrections: await this.withNames(corrections),
      policyAbsences: policyAbsences.map((a) => ({ id: a.id, kind: a.kind, policy: a.policy.name, date: dateToYmd(a.date), arrivalDates: a.arrivalDates.map(dateToYmd) })),
    };
  }

  // --------------------------------------------------------------- corrections

  private async withNames<T extends { requestedById: number; decidedById: number | null; date: Date }>(rows: T[]) {
    const ids = [...new Set(rows.flatMap((r) => [r.requestedById, r.decidedById ?? 0]))].filter(Boolean);
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return rows.map((r) => ({ ...r, date: dateToYmd(r.date), requestedBy: users.get(r.requestedById) ?? null, decidedBy: r.decidedById ? users.get(r.decidedById) ?? null : null }));
  }

  async listCorrections(actor: AuthUser, status?: CorrectionStatus) {
    const where: Prisma.AttendanceCorrectionWhereInput = status ? { status } : {};
    if (!STAFF.includes(actor.role)) where.OR = [{ requestedById: actor.id }, { employee: await this.employees.scope(actor) }];
    const rows = await this.prisma.attendanceCorrection.findMany({
      where,
      include: { employee: { select: EMPLOYEE_SELECT } },
      orderBy: [{ createdAt: 'desc' }],
      take: 500,
    });
    return this.withNames(rows);
  }

  async createCorrection(actor: AuthUser, dto: CreateCorrectionDto, ip?: string) {
    const e = await this.visibleEmployee(actor, dto.employeeId);
    const staff = STAFF.includes(actor.role);
    if (!staff && e.userId === actor.id) throw new ForbiddenException('You cannot correct your own attendance. Ask HR.');
    if (!dto.checkIn && !dto.checkOut && !dto.setStatus) throw new BadRequestException('Give a check-in time, a check-out time, or a status');
    if (dto.date > (await this.today())) throw new BadRequestException('You cannot correct a future date');
    if (dto.date < dateToYmd(e.hiredDate)) throw new BadRequestException('That date is before the employee was hired');
    let c = await this.prisma.attendanceCorrection.create({
      data: {
        employeeId: e.id, date: ymdToDate(dto.date), checkIn: dto.checkIn ?? null, checkOut: dto.checkOut ?? null,
        setStatus: dto.setStatus ?? null, reason: dto.reason, requestedById: actor.id,
      },
    });
    const details = { id: c.id, employeeId: e.user.employeeId, date: dto.date, checkIn: c.checkIn, checkOut: c.checkOut, setStatus: c.setStatus, reason: c.reason };
    if (staff) {
      await this.apply(c);
      c = await this.prisma.attendanceCorrection.update({ where: { id: c.id }, data: { status: 'APPROVED', decidedById: actor.id, decidedAt: new Date() } });
      await this.audit.log({ userId: actor.id, action: 'ATTENDANCE_CORRECTED', entity: 'Attendance', ip, details });
      return { ...(await this.withNames([c]))[0], message: 'Correction applied.' };
    }
    await this.audit.log({ userId: actor.id, action: 'ATTENDANCE_CORRECTION_REQUESTED', entity: 'Attendance', ip, details });
    return { ...(await this.withNames([c]))[0], message: 'Correction sent to HR for approval.' };
  }

  async decide(actor: AuthUser, id: number, approve: boolean, note: string | null | undefined, ip?: string) {
    const c = await this.prisma.attendanceCorrection.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Correction not found');
    if (c.status !== 'PENDING') throw new BadRequestException(`This correction was already ${c.status.toLowerCase()}`);
    if (!approve && !note) throw new BadRequestException('Give a reason for rejecting');
    if (!STAFF.includes(actor.role)) {
      // a role given attendance.approve decides only inside its own scope, and never on its own request
      await this.visibleEmployee(actor, c.employeeId);
      if (c.requestedById === actor.id) throw new ForbiddenException('You cannot decide on a correction you asked for');
    }
    // claim the correction first, so a double click or two approvers never apply it twice
    const claimed = await this.prisma.attendanceCorrection.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: actor.id, decidedAt: new Date(), decisionNote: note ?? null },
    });
    if (!claimed.count) throw new BadRequestException('This correction was already decided');
    if (approve) {
      try {
        await this.apply(c);
      } catch (err) {
        await this.prisma.attendanceCorrection.update({ where: { id }, data: { status: 'PENDING', decidedById: null, decidedAt: null, decisionNote: null } });
        throw err;
      }
    }
    const after = await this.prisma.attendanceCorrection.findUniqueOrThrow({ where: { id } });
    await this.audit.log({
      userId: actor.id, action: approve ? 'ATTENDANCE_CORRECTION_APPROVED' : 'ATTENDANCE_CORRECTION_REJECTED', entity: 'Attendance', ip,
      details: { id, employeeId: c.employeeId, date: dateToYmd(c.date), note: note ?? null },
    });
    return (await this.withNames([after]))[0];
  }

  /** Manual punches go in as punches (source MANUAL); a status override locks the day. */
  private async apply(c: { employeeId: number; date: Date; checkIn: string | null; checkOut: string | null; setStatus: AttendanceStatus | null; reason: string }) {
    const e = await this.prisma.employee.findUniqueOrThrow({ where: { id: c.employeeId }, include: { shift: true } });
    const { tz } = await this.company();
    const date = dateToYmd(c.date);
    const punches: Date[] = [];
    if (c.checkIn) punches.push(zonedTime(date, c.checkIn, tz));
    if (c.checkOut) {
      const ref = c.checkIn ?? e.shift?.startTime ?? '00:00';
      punches.push(zonedTime(c.checkOut <= ref ? addDays(date, 1) : date, c.checkOut, tz));
    }
    if (punches.length) {
      await this.prisma.devicePunch.createMany({
        data: punches.map((punchTime) => ({ deviceId: null, deviceUserId: e.deviceUserId, userId: e.userId, punchTime, source: 'MANUAL' })),
      });
      if (!c.setStatus) {
        // new punches: let the rules decide again, even if the day had been fixed by hand before
        await this.prisma.attendance.updateMany({ where: { employeeId: e.id, date: c.date }, data: { isManual: false } });
      }
    }
    await this.serial(() => this.processRange(date, date, [e.id]));
    if (c.setStatus) {
      await this.prisma.attendance.upsert({
        where: { employeeId_date: { employeeId: e.id, date: c.date } },
        update: { status: c.setStatus, isManual: true, note: c.reason },
        create: { employeeId: e.id, date: c.date, status: c.setStatus, isManual: true, note: c.reason, shiftId: e.shiftId, shiftName: e.shift?.name ?? null },
      });
    }
  }
}
