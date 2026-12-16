import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DayPart, LeaveKind, LeaveStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/current-user.decorator';
import { AppEvents } from '../events/app-events';
import { HolidaysService } from '../holidays/holidays.service';
import { EmployeesService } from '../employees/employees.service';
import { addDays, dateToYmd, daysBetween, eachDay, localYmd, resolveTz, ymdToDate } from '../common/tz';
import { buildSchedule } from '../attendance/engine';
import { CreateLeaveRequestDto, ListLeaveQuery } from './dto';

const STAFF: Role[] = [Role.ADMIN, Role.HR];
const MATERNITY_MAX_DAYS = 112;
const MATERNITY_MIN_SERVICE_YEARS = 2;
type ChainStep = { level: number; userId: number | null };

const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? 0 : Number(d));
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Start of the service year that contains `date` (balances reset on the hiring anniversary). */
export function serviceYearStart(hired: string, date: string) {
  const [hy, hm, hd] = hired.split('-').map(Number);
  let y = Number(date.slice(0, 4));
  const at = (yy: number) => {
    // 29 Feb anniversaries fall on 28 Feb in other years
    const last = new Date(Date.UTC(yy, hm, 0)).getUTCDate();
    return `${yy}-${String(hm).padStart(2, '0')}-${String(Math.min(hd, last)).padStart(2, '0')}`;
  };
  if (at(y) > date) y--;
  return y < hy ? hired : at(y);
}

const REQUEST_INCLUDE = {
  employee: {
    select: {
      id: true, userId: true, departmentId: true, leaveCategory: true,
      user: { select: { name: true, employeeId: true } },
      department: { select: { id: true, name: true } },
      designation: { select: { id: true, name: true } },
    },
  },
  leaveType: { select: { id: true, name: true, code: true, kind: true, isPaid: true } },
  actions: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.LeaveRequestInclude;
type RequestRow = Prisma.LeaveRequestGetPayload<{ include: typeof REQUEST_INCLUDE }>;

/**
 * Leave requests, balances and the approval chain (plan 3.9).
 * Balances are worked out from the leave policy and approved requests, per service year
 * (from the hiring anniversary), so a rollover needs no stored counters.
 */
@Injectable()
export class LeaveService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private events: AppEvents,
    private holidays: HolidaysService,
    private employees: EmployeesService,
  ) {}

  private async tz() {
    const c = await this.prisma.company.findUnique({ where: { id: 1 } });
    return { tz: resolveTz(c?.timeZone), rule: { officeStart: c?.officeStart ?? null, officeEnd: c?.officeEnd ?? null, workingDays: c?.workingDays ?? [] } };
  }

  async today() {
    return localYmd(new Date(), (await this.tz()).tz);
  }

  // ------------------------------------------------------------------ days

  /** Leave days in a range: working days only (weekly off days and holidays are free); maternity counts every day. */
  async countDays(employeeId: number, start: string, end: string, part: DayPart, kind: LeaveKind) {
    if (part !== DayPart.FULL) return start === end ? 0.5 : NaN;
    if (kind === LeaveKind.MATERNITY) return daysBetween(start, end) + 1;
    const e = await this.prisma.employee.findUniqueOrThrow({ where: { id: employeeId }, include: { shift: true } });
    const { tz, rule } = await this.tz();
    const hol = await this.holidays.datesBetween(start, end);
    let n = 0;
    for (const d of eachDay(start, end)) if (!hol.has(d) && !buildSchedule(d, e.shift, rule, tz).offDay) n++;
    return n;
  }

  // -------------------------------------------------------------- balances

  async balances(actor: AuthUser, employeeId?: number, on?: string) {
    const e = await this.visible(actor, employeeId);
    const date = on ?? (await this.today());
    const hired = dateToYmd(e.hiredDate);
    const types = await this.prisma.leaveType.findMany({ where: { isActive: true }, include: { policies: { where: { category: e.leaveCategory } } }, orderBy: { id: 'asc' } });
    const reqs = await this.prisma.leaveRequest.findMany({
      where: { employeeId: e.id, status: { in: [LeaveStatus.APPROVED, LeaveStatus.PENDING] } },
      select: { leaveTypeId: true, startDate: true, days: true, status: true },
    });
    const periodStart = serviceYearStart(hired, date);
    const nextYear = (ys: string) => serviceYearStart(hired, addDays(ys, 370)); // the anniversary after ys
    const periodEnd = addDays(nextYear(periodStart), -1);
    return {
      employee: { id: e.id, name: e.user.name, employeeId: e.user.employeeId, category: e.leaveCategory, hiredDate: hired },
      periodStart,
      periodEnd,
      types: types.map((t) => {
        const p = t.policies[0];
        const unlimited = t.kind === LeaveKind.UNPAID || t.kind === LeaveKind.COMPENSATORY;
        const usedIn = (from: string, to: string, status: LeaveStatus) => reqs
          .filter((r) => r.leaveTypeId === t.id && r.status === status && dateToYmd(r.startDate) >= from && dateToYmd(r.startDate) <= to)
          .reduce((s, r) => s + num(r.days), 0);
        // walk the service years from hiring, carrying leftovers forward
        let carried = 0;
        let ys = hired;
        let guard = 0;
        while (ys < periodStart && guard++ < 80) {
          const nextStart = nextYear(ys);
          const left = num(p?.daysPerYear) + carried - usedIn(ys, addDays(nextStart, -1), LeaveStatus.APPROVED);
          carried = p?.carryForward ? Math.max(0, Math.min(left, num(p.maxCarryForward))) : 0;
          ys = nextStart;
        }
        const entitled = num(p?.daysPerYear);
        const used = usedIn(periodStart, periodEnd, LeaveStatus.APPROVED);
        const pending = usedIn(periodStart, periodEnd, LeaveStatus.PENDING);
        return {
          leaveType: { id: t.id, name: t.name, code: t.code, kind: t.kind, isPaid: t.isPaid, allowHalfDay: t.allowHalfDay, requiresDocument: t.requiresDocument },
          entitled, carried: round1(carried), used: round1(used), pending: round1(pending),
          available: unlimited ? null : round1(entitled + carried - used - pending),
          eligible: unlimited || (!!p && num(p.daysPerYear) > 0),
        };
      }),
    };
  }

  // --------------------------------------------------------------- helpers

  private async visible(actor: AuthUser, employeeId?: number) {
    const where: Prisma.EmployeeWhereInput = employeeId ? { AND: [{ id: employeeId }, await this.employees.scope(actor)] } : { userId: actor.id };
    const e = await this.prisma.employee.findFirst({ where, include: { user: { select: { name: true, employeeId: true } }, reportsTo: { select: { userId: true } } } });
    if (!e) throw new NotFoundException(employeeId ? 'Employee not found' : 'Your account has no employee profile');
    return e;
  }

  /** Approval chain for a person: their department's tiers, resolved to people. Empty = HR/Admin decide. */
  private async resolveChain(e: { userId: number; departmentId: number | null; reportsTo: { userId: number } | null }): Promise<ChainStep[]> {
    const tiers = e.departmentId ? await this.prisma.leaveApprovalTier.findMany({ where: { departmentId: e.departmentId }, orderBy: { level: 'asc' } }) : [];
    const people: number[] = [];
    for (const t of tiers) {
      const u = t.type === 'REPORTS_TO' ? e.reportsTo?.userId ?? null : t.userId;
      if (u && u !== e.userId && people[people.length - 1] !== u) people.push(u);
    }
    return people.length ? people.map((userId, i) => ({ level: i + 1, userId })) : [{ level: 1, userId: null }];
  }

  private chain(r: { chain: Prisma.JsonValue }) {
    return (r.chain as ChainStep[] | null) ?? [];
  }

  private canDecide(actor: AuthUser, r: { chain: Prisma.JsonValue; currentLevel: number }) {
    if (STAFF.includes(actor.role)) return true;
    const step = this.chain(r).find((s) => s.level === r.currentLevel);
    return !!step && step.userId === actor.id;
  }

  private async names(ids: number[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  private async shape(rows: RequestRow[], actor: AuthUser) {
    const ids = rows.flatMap((r) => [r.filedById, ...r.actions.map((a) => a.userId), ...this.chain(r).map((s) => s.userId ?? 0)]).filter(Boolean);
    const names = await this.names(ids);
    return rows.map((r) => ({
      ...r,
      startDate: dateToYmd(r.startDate),
      endDate: dateToYmd(r.endDate),
      overtimeDate: r.overtimeDate ? dateToYmd(r.overtimeDate) : null,
      days: num(r.days),
      filedBy: names.get(r.filedById) ?? null,
      chain: this.chain(r).map((s) => ({ ...s, name: s.userId ? names.get(s.userId) ?? null : 'HR / Admin' })),
      actions: r.actions.map((a) => ({ ...a, by: names.get(a.userId) ?? null })),
      canDecide: (r.status === LeaveStatus.PENDING || r.cancelRequested) && this.canDecide(actor, r),
    }));
  }

  /**
   * Applies a change to a request only if nobody changed it since it was read, so a double click
   * or two approvers at once never approve a tier twice or decide a request twice.
   */
  private async claim(
    r: { id: number; updatedAt: Date },
    data: Prisma.LeaveRequestUncheckedUpdateManyInput,
    action: { userId: number; action: string; level?: number; note?: string | null },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.leaveRequest.updateMany({ where: { id: r.id, updatedAt: r.updatedAt }, data });
      if (!c.count) throw new ConflictException('Someone else changed this request a moment ago. Reload and look again.');
      await tx.leaveAction.create({ data: { requestId: r.id, ...action } });
      return tx.leaveRequest.findUniqueOrThrow({ where: { id: r.id }, include: REQUEST_INCLUDE });
    });
  }

  private async get(id: number) {
    const r = await this.prisma.leaveRequest.findUnique({ where: { id }, include: REQUEST_INCLUDE });
    if (!r) throw new NotFoundException('Leave request not found');
    return r;
  }

  private changed(r: { employeeId: number; startDate: Date; endDate: Date }) {
    this.events.emit('leave.changed', { employeeId: r.employeeId, from: dateToYmd(r.startDate), to: dateToYmd(r.endDate) });
  }

  // -------------------------------------------------------------- requests

  async list(actor: AuthUser, q: ListLeaveQuery) {
    const scope = q.scope ?? 'mine';
    const and: Prisma.LeaveRequestWhereInput[] = [];
    if (scope === 'mine') and.push({ employee: { userId: actor.id } });
    if (scope === 'team') and.push({ employee: await this.employees.scope(actor) });
    if (scope === 'approvals') {
      and.push({ OR: [{ status: LeaveStatus.PENDING }, { status: LeaveStatus.APPROVED, cancelRequested: true }] });
      and.push({ employee: { userId: { not: actor.id } } });
    }
    if (q.status) and.push({ status: q.status });
    if (q.from) and.push({ endDate: { gte: ymdToDate(q.from) } });
    if (q.to) and.push({ startDate: { lte: ymdToDate(q.to) } });
    if (q.departmentId) and.push({ employee: { departmentId: q.departmentId } });
    if (q.employeeId) and.push({ employeeId: q.employeeId });
    let rows = await this.prisma.leaveRequest.findMany({ where: { AND: and }, include: REQUEST_INCLUDE, orderBy: [{ startDate: 'desc' }, { id: 'desc' }], take: 1000 });
    if (scope === 'approvals') rows = rows.filter((r) => this.canDecide(actor, r));
    return this.shape(rows, actor);
  }

  async create(actor: AuthUser, dto: CreateLeaveRequestDto, ip?: string) {
    const forOther = !!dto.employeeId;
    const e = await this.visible(actor, dto.employeeId);
    if (forOther && e.userId !== actor.id) {
      if (actor.role === Role.EMPLOYEE || actor.role === Role.DIRECTOR) throw new ForbiddenException('You cannot file leave for someone else');
    }
    if (e.status !== 'ACTIVE') throw new BadRequestException('This employee has resigned');
    const type = await this.prisma.leaveType.findUnique({ where: { id: dto.leaveTypeId } });
    if (!type || !type.isActive) throw new BadRequestException('Choose an active leave type');
    const start = dto.startDate;
    const end = dto.endDate ?? dto.startDate;
    const part = dto.dayPart ?? DayPart.FULL;
    if (end < start) throw new BadRequestException('The last day cannot be before the first day');
    if (start < dateToYmd(e.hiredDate)) throw new BadRequestException('Leave cannot start before the hiring date');
    if (daysBetween(start, end) + 1 > 200) throw new BadRequestException('A request can cover at most 200 days');
    if (part !== DayPart.FULL) {
      if (start !== end) throw new BadRequestException('A half day is for one date only');
      if (!type.allowHalfDay) throw new BadRequestException(`${type.name} cannot be taken as a half day`);
    }

    const days = await this.countDays(e.id, start, end, part, type.kind);
    if (!days) throw new BadRequestException('Those dates are all weekly off days or holidays');

    // every overlapping request must be checked: a day can already hold a morning and an afternoon half
    const overlaps = await this.prisma.leaveRequest.findMany({
      where: { employeeId: e.id, status: { in: [LeaveStatus.PENDING, LeaveStatus.APPROVED] }, startDate: { lte: ymdToDate(end) }, endDate: { gte: ymdToDate(start) } },
    });
    for (const overlap of overlaps) {
      const halves = part !== DayPart.FULL && overlap.dayPart !== DayPart.FULL && overlap.dayPart !== part;
      if (!halves) throw new ConflictException(`This overlaps another leave request (${dateToYmd(overlap.startDate)} to ${dateToYmd(overlap.endDate)})`);
    }

    let overtimeDate: Date | null = null;
    if (type.kind === LeaveKind.COMPENSATORY) {
      if (!dto.overtimeDate) throw new BadRequestException('Choose the overtime day this compensatory leave is for');
      if (days > 1) throw new BadRequestException('One overtime day gives at most one day of compensatory leave');
      const ot = await this.prisma.attendance.findUnique({ where: { employeeId_date: { employeeId: e.id, date: ymdToDate(dto.overtimeDate) } } });
      if (!ot || !(ot.status === 'HOLIDAY_DUTY' || ot.overtimeMinutes >= 240)) {
        throw new BadRequestException('That day has no holiday duty or at least 4 hours of overtime');
      }
      const claimed = await this.prisma.leaveRequest.findFirst({ where: { employeeId: e.id, overtimeDate: ot.date, status: { in: [LeaveStatus.PENDING, LeaveStatus.APPROVED] } } });
      if (claimed) throw new ConflictException('That overtime day has already been claimed');
      overtimeDate = ot.date;
    }
    if (type.kind === LeaveKind.MATERNITY) {
      if (days > MATERNITY_MAX_DAYS) throw new BadRequestException(`Maternity leave is at most ${MATERNITY_MAX_DAYS} days`);
      const service = daysBetween(dateToYmd(e.hiredDate), start) / 365.25;
      if (service < MATERNITY_MIN_SERVICE_YEARS) throw new BadRequestException(`Maternity leave needs at least ${MATERNITY_MIN_SERVICE_YEARS} years of service`);
    }
    if (type.kind !== LeaveKind.UNPAID && type.kind !== LeaveKind.COMPENSATORY) {
      const bal = (await this.balances(actor, e.id, start)).types.find((t) => t.leaveType.id === type.id)!;
      if (!bal.eligible) throw new BadRequestException(`${type.name} leave is not available for this employee's category`);
      if (bal.available! < days) throw new BadRequestException(`Not enough ${type.name} leave: ${bal.available} day(s) left, ${days} asked`);
    }

    const chain = await this.resolveChain(e);
    const r = await this.prisma.leaveRequest.create({
      data: {
        employeeId: e.id, leaveTypeId: type.id, startDate: ymdToDate(start), endDate: ymdToDate(end), dayPart: part, days, reason: dto.reason,
        overtimeDate, chain: chain as unknown as Prisma.InputJsonValue, filedById: actor.id,
        actions: { create: { userId: actor.id, action: e.userId === actor.id ? 'FILED' : 'FILED_ON_BEHALF' } },
      },
      include: REQUEST_INCLUDE,
    });
    await this.audit.log({
      userId: actor.id, action: e.userId === actor.id ? 'LEAVE_REQUESTED' : 'LEAVE_REQUESTED_ON_BEHALF', entity: 'Leave', ip,
      details: { id: r.id, employeeId: e.user.employeeId, type: type.name, start, end, days },
    });
    return (await this.shape([r], actor))[0];
  }

  async approve(actor: AuthUser, id: number, note: string | null | undefined, ip?: string) {
    const r = await this.get(id);
    if (r.cancelRequested && r.status === LeaveStatus.APPROVED) return this.decideCancel(actor, r, true, note, ip);
    if (r.status !== LeaveStatus.PENDING) throw new BadRequestException(`This request is already ${r.status.toLowerCase()}`);
    if (r.employee.userId === actor.id) throw new ForbiddenException('You cannot approve your own leave');
    if (!this.canDecide(actor, r)) throw new ForbiddenException('You are not the approver at this step');
    const last = Math.max(...this.chain(r).map((s) => s.level));
    const done = r.currentLevel >= last;
    const after = await this.claim(
      r,
      done ? { status: LeaveStatus.APPROVED, decidedAt: new Date() } : { currentLevel: r.currentLevel + 1 },
      { userId: actor.id, action: 'APPROVED', level: r.currentLevel, note: note ?? null },
    );
    if (done) this.changed(after);
    await this.audit.log({ userId: actor.id, action: done ? 'LEAVE_APPROVED' : 'LEAVE_TIER_APPROVED', entity: 'Leave', ip, details: { id, level: r.currentLevel, note: note ?? null } });
    return (await this.shape([after], actor))[0];
  }

  async reject(actor: AuthUser, id: number, note: string | null | undefined, ip?: string) {
    const r = await this.get(id);
    if (!note) throw new BadRequestException('Give a reason for rejecting');
    if (r.cancelRequested && r.status === LeaveStatus.APPROVED) return this.decideCancel(actor, r, false, note, ip);
    if (r.status !== LeaveStatus.PENDING) throw new BadRequestException(`This request is already ${r.status.toLowerCase()}`);
    if (r.employee.userId === actor.id) throw new ForbiddenException('You cannot decide on your own leave');
    if (!this.canDecide(actor, r)) throw new ForbiddenException('You are not the approver at this step');
    const after = await this.claim(r, { status: LeaveStatus.REJECTED, decidedAt: new Date() }, { userId: actor.id, action: 'REJECTED', level: r.currentLevel, note });
    await this.audit.log({ userId: actor.id, action: 'LEAVE_REJECTED', entity: 'Leave', ip, details: { id, level: r.currentLevel, note } });
    return (await this.shape([after], actor))[0];
  }

  /** Employee: withdraw a pending request, or ask to cancel an approved one (it stays active until approved). */
  async requestCancel(actor: AuthUser, id: number, reason: string | null | undefined, ip?: string) {
    const r = await this.get(id);
    if (r.employee.userId !== actor.id && r.filedById !== actor.id) throw new ForbiddenException('Only the employee can ask to cancel their leave');
    if (r.status === LeaveStatus.PENDING) {
      const after = await this.claim(r, { status: LeaveStatus.CANCELLED }, { userId: actor.id, action: 'WITHDRAWN', note: reason ?? null });
      await this.audit.log({ userId: actor.id, action: 'LEAVE_WITHDRAWN', entity: 'Leave', ip, details: { id } });
      return (await this.shape([after], actor))[0];
    }
    if (r.status !== LeaveStatus.APPROVED) throw new BadRequestException(`This request is ${r.status.toLowerCase()}`);
    if (r.cancelRequested) throw new BadRequestException('Cancellation was already asked for');
    if (!reason) throw new BadRequestException('Give a reason for cancelling');
    const after = await this.claim(r, { cancelRequested: true, cancelReason: reason, currentLevel: 1 }, { userId: actor.id, action: 'CANCEL_REQUESTED', note: reason });
    await this.audit.log({ userId: actor.id, action: 'LEAVE_CANCEL_REQUESTED', entity: 'Leave', ip, details: { id, reason } });
    return (await this.shape([after], actor))[0];
  }

  /** A cancellation request is decided by the first approver in the chain (or HR/Admin). */
  private async decideCancel(actor: AuthUser, r: RequestRow, approve: boolean, note: string | null | undefined, ip?: string) {
    if (r.employee.userId === actor.id) throw new ForbiddenException('You cannot decide on your own leave');
    if (!this.canDecide(actor, { chain: r.chain, currentLevel: 1 })) throw new ForbiddenException('You are not an approver for this leave');
    const after = await this.claim(
      r,
      { cancelRequested: false, ...(approve ? { status: LeaveStatus.CANCELLED } : {}) },
      { userId: actor.id, action: approve ? 'CANCEL_APPROVED' : 'CANCEL_REJECTED', note: note ?? null },
    );
    if (approve) this.changed(after);
    await this.audit.log({ userId: actor.id, action: approve ? 'LEAVE_CANCELLED' : 'LEAVE_CANCEL_REJECTED', entity: 'Leave', ip, details: { id: r.id, note: note ?? null } });
    return (await this.shape([after], actor))[0];
  }

  /** Roles with leave.cancel cancel directly: HR/Admin anyone, others only people they can see. A reason is needed once it was approved. */
  async cancel(actor: AuthUser, id: number, reason: string | null | undefined, ip?: string) {
    const r = await this.get(id);
    // who may cancel is the leave.cancel permission (checked on the route); outside HR/Admin only within their own scope
    if (!STAFF.includes(actor.role)) {
      await this.visible(actor, r.employeeId);
      // a Manager's own approved leave goes through Request cancel, like everyone else's
      if (r.employee.userId === actor.id && r.status === LeaveStatus.APPROVED) {
        throw new ForbiddenException('Use Request cancel for your own approved leave');
      }
    }
    if (r.status === LeaveStatus.CANCELLED || r.status === LeaveStatus.REJECTED) throw new BadRequestException(`This request is already ${r.status.toLowerCase()}`);
    if (r.status === LeaveStatus.APPROVED && !reason) throw new BadRequestException('Give a reason for cancelling approved leave');
    const wasApproved = r.status === LeaveStatus.APPROVED;
    const after = await this.claim(r, { status: LeaveStatus.CANCELLED, cancelRequested: false }, { userId: actor.id, action: 'CANCELLED', note: reason ?? null });
    if (wasApproved) this.changed(after);
    await this.audit.log({ userId: actor.id, action: 'LEAVE_CANCELLED', entity: 'Leave', ip, details: { id, reason: reason ?? null, wasApproved } });
    return (await this.shape([after], actor))[0];
  }

  /** Approved leave on a day, hospital-wide or for the people the viewer may see ("Team on Leave"). */
  async onLeave(actor: AuthUser, date?: string) {
    const d = ymdToDate(date ?? (await this.today()));
    const rows = await this.prisma.leaveRequest.findMany({
      where: { status: LeaveStatus.APPROVED, startDate: { lte: d }, endDate: { gte: d }, employee: await this.employees.scope(actor) },
      include: REQUEST_INCLUDE,
      orderBy: { startDate: 'asc' },
    });
    return this.shape(rows, actor);
  }
}
