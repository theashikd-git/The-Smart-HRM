import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, Role, RosterEntry, RosterState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/current-user.decorator';
import { AppEvents } from '../events/app-events';
import { EmployeesService } from '../employees/employees.service';
import { HolidaysService } from '../holidays/holidays.service';
import { dateToYmd, daysBetween, eachDay, localYmd, resolveTz, ymdToDate } from '../common/tz';
import { ApprovalsQuery, DecideRosterDto, RosterChangeDto, RosterQuery, SaveRosterDto } from './dto';

const STAFF: Role[] = [Role.ADMIN, Role.HR];
const MAX_VIEW_DAYS = 62;
const MAX_REACH_DAYS = 366;

type Actor = AuthUser & { ip?: string };
type Value = { shiftId: number | null; isOff: boolean };

const sameValue = (a: Value, b: Value) => a.isOff === b.isOff && (a.isOff || a.shiftId === b.shiftId);

const REQUEST_INCLUDE = {
  employee: {
    select: {
      id: true,
      user: { select: { name: true, employeeId: true } },
      department: { select: { id: true, name: true } },
    },
  },
  shift: { select: { id: true, name: true, code: true, startTime: true, endTime: true } },
} satisfies Prisma.RosterEntryInclude;

/**
 * Duty roster: one row per employee per day.
 * Today and later dates take effect at once. Past dates need a reason; HR/Admin changes apply at once,
 * Manager/Supervisor changes wait as PENDING (or REMOVAL_PENDING for a clear) until HR/Admin decides.
 * A pending row keeps the value it would replace (prev*), so a reject puts the old duty back.
 */
@Injectable()
export class RosterService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private events: AppEvents,
    private employees: EmployeesService,
    private holidays: HolidaysService,
    private permissions: PermissionsService,
  ) {}

  private async today() {
    const c = await this.prisma.company.findUnique({ where: { id: 1 }, select: { timeZone: true } });
    return localYmd(new Date(), resolveTz(c?.timeZone));
  }

  /** Attendance re-processes the days that already started. */
  private changed(rows: { employeeId: number; date: string }[], today: string) {
    const past = rows.filter((r) => r.date <= today);
    if (!past.length) return;
    const dates = past.map((r) => r.date).sort();
    this.events.emit('roster.changed', { employeeIds: [...new Set(past.map((r) => r.employeeId))], from: dates[0], to: dates[dates.length - 1] });
  }

  // ---------------------------------------------------------------- view

  async view(actor: AuthUser, q: RosterQuery) {
    if (q.from > q.to) throw new BadRequestException('"From" must be on or before "To"');
    if (daysBetween(q.from, q.to) + 1 > MAX_VIEW_DAYS) throw new BadRequestException(`Show at most ${MAX_VIEW_DAYS} days at a time`);
    const today = await this.today();
    const and: Prisma.EmployeeWhereInput[] = [await this.employees.scope(actor), { status: 'ACTIVE' }, { hiredDate: { lte: ymdToDate(q.to) } }];
    if (q.departmentId) and.push({ departmentId: q.departmentId });
    if (q.employeeId) and.push({ id: q.employeeId });
    const emps = await this.prisma.employee.findMany({
      where: { AND: and },
      select: {
        id: true, shiftId: true, departmentId: true, hiredDate: true,
        user: { select: { name: true, employeeId: true, role: true } },
        department: { select: { id: true, name: true } },
        designation: { select: { name: true } },
      },
      orderBy: { user: { employeeId: 'asc' } },
      take: 2000,
    });
    const ids = emps.map((e) => e.id);
    const range = { gte: ymdToDate(q.from), lte: ymdToDate(q.to) };
    const [entries, attendance, leave, holidays, shifts] = await Promise.all([
      this.prisma.rosterEntry.findMany({ where: { employeeId: { in: ids }, date: range } }),
      this.prisma.attendance.findMany({
        where: { employeeId: { in: ids }, date: { gte: range.gte, lt: ymdToDate(today) } },
        select: { employeeId: true, date: true, status: true },
      }),
      this.prisma.leaveRequest.findMany({
        where: { employeeId: { in: ids }, status: 'APPROVED', startDate: { lte: range.lte }, endDate: { gte: range.gte } },
        select: { employeeId: true, startDate: true, endDate: true, dayPart: true, leaveType: { select: { name: true } } },
      }),
      this.holidays.datesBetween(q.from, q.to),
      this.prisma.shift.findMany({
        where: { isActive: true },
        select: { id: true, name: true, code: true, type: true, startTime: true, endTime: true, requiredMinutes: true, breakMinutes: true, departmentId: true },
        orderBy: [{ startTime: 'asc' }, { name: 'asc' }],
      }),
    ]);
    const requesters = await this.names(entries.map((e) => e.requestedById));
    const leaveDays: { employeeId: number; date: string; name: string; half: boolean }[] = [];
    for (const l of leave) {
      for (const d of eachDay(dateToYmd(l.startDate), dateToYmd(l.endDate))) {
        if (d >= q.from && d <= q.to) leaveDays.push({ employeeId: l.employeeId, date: d, name: l.leaveType.name, half: l.dayPart !== 'FULL' });
      }
    }
    return {
      from: q.from, to: q.to, today,
      canEdit: await this.permissions.has(actor.role, 'roster.edit'),
      pastApplies: STAFF.includes(actor.role),
      employees: emps.map((e) => ({
        id: e.id, name: e.user.name, employeeId: e.user.employeeId, role: e.user.role,
        department: e.department, designation: e.designation?.name ?? null, defaultShiftId: e.shiftId, hiredDate: dateToYmd(e.hiredDate),
      })),
      entries: entries.map((r) => this.shapeEntry(r, requesters)),
      attendance: attendance.map((a) => ({ employeeId: a.employeeId, date: dateToYmd(a.date), status: a.status })),
      leave: leaveDays,
      holidays: [...holidays.entries()].map(([date, name]) => ({ date, name })),
      shifts,
    };
  }

  private async names(ids: (number | null)[]) {
    const want = [...new Set(ids.filter((x): x is number => !!x))];
    if (!want.length) return new Map<number, string>();
    const users = await this.prisma.user.findMany({ where: { id: { in: want } }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  private shapeEntry(r: RosterEntry, requesters: Map<number, string>) {
    return {
      id: r.id, employeeId: r.employeeId, date: dateToYmd(r.date), shiftId: r.shiftId, isOff: r.isOff, state: r.state,
      prevExists: r.prevExists, prevShiftId: r.prevShiftId, prevIsOff: r.prevIsOff,
      reason: r.reason, requestedBy: r.requestedById ? requesters.get(r.requestedById) ?? null : null,
      requestedAt: r.requestedAt, updatedAt: r.updatedAt,
    };
  }

  // ---------------------------------------------------------------- save

  async save(actor: Actor, dto: SaveRosterDto) {
    if (!(await this.permissions.has(actor.role, 'roster.edit'))) throw new ForbiddenException('You cannot change the roster');
    const staff = STAFF.includes(actor.role);
    const today = await this.today();
    const reason = dto.reason ?? null;

    const seen = new Set<string>();
    for (const c of dto.changes) {
      const k = `${c.employeeId}:${c.date}`;
      if (seen.has(k)) throw new BadRequestException(`The same day is changed twice (employee ${c.employeeId}, ${c.date})`);
      seen.add(k);
      if (Math.abs(daysBetween(today, c.date)) > MAX_REACH_DAYS) throw new BadRequestException(`${c.date} is more than a year away`);
      if (c.action === 'SHIFT' && !c.shiftId) throw new BadRequestException('Choose a shift');
      if (c.action !== 'SHIFT' && c.shiftId) throw new BadRequestException('A shift is only given with action SHIFT');
    }
    const hasPast = dto.changes.some((c) => c.date < today);
    if (hasPast && !reason) throw new BadRequestException('A reason is needed for changes to past dates');

    // who: active employees you may manage
    const empIds = [...new Set(dto.changes.map((c) => c.employeeId))];
    const emps = await this.prisma.employee.findMany({
      where: { AND: [{ id: { in: empIds } }, await this.employees.scope(actor)] },
      select: { id: true, status: true, departmentId: true, hiredDate: true, user: { select: { name: true } } },
    });
    const empMap = new Map(emps.map((e) => [e.id, e]));
    for (const id of empIds) {
      const e = empMap.get(id);
      if (!e) throw new ForbiddenException('You can only change the roster of your own department');
      if (e.status !== 'ACTIVE') throw new BadRequestException(`${e.user.name} is not active`);
    }

    // what: active shifts, general or of the employee's department
    const shiftIds = [...new Set(dto.changes.map((c) => c.shiftId).filter((x): x is number => !!x))];
    const shifts = new Map((await this.prisma.shift.findMany({ where: { id: { in: shiftIds } } })).map((s) => [s.id, s]));
    for (const c of dto.changes) {
      if (c.action !== 'SHIFT') continue;
      const s = shifts.get(c.shiftId!);
      if (!s) throw new BadRequestException('Shift not found');
      if (!s.isActive) throw new BadRequestException(`Shift "${s.name}" is inactive`);
      const e = empMap.get(c.employeeId)!;
      if (s.departmentId && s.departmentId !== e.departmentId) throw new BadRequestException(`Shift "${s.name}" belongs to another department than ${e.user.name}`);
    }

    const existing = new Map(
      (await this.prisma.rosterEntry.findMany({
        where: { OR: dto.changes.map((c) => ({ employeeId: c.employeeId, date: ymdToDate(c.date) })) },
      })).map((r) => [`${r.employeeId}:${dateToYmd(r.date)}`, r]),
    );

    const counts = { applied: 0, cleared: 0, pending: 0, removalPending: 0, unchanged: 0 };
    const effective: { employeeId: number; date: string }[] = [];
    const now = new Date();
    const ops: Prisma.PrismaPromise<unknown>[] = [];

    for (const c of dto.changes) {
      const key = `${c.employeeId}:${c.date}`;
      const row = existing.get(key);
      const want: Value = { shiftId: c.action === 'SHIFT' ? c.shiftId! : null, isOff: c.action === 'OFF' };
      const date = ymdToDate(c.date);
      const where = { employeeId_date: { employeeId: c.employeeId, date } };
      const past = c.date < today;

      if (!past || staff) {
        // takes effect now (and settles any request waiting on this day)
        if (c.action === 'CLEAR') {
          if (!row) { counts.unchanged++; continue; }
          ops.push(this.prisma.rosterEntry.delete({ where }));
          counts.cleared++;
        } else {
          if (row && row.state === 'ACTIVE' && sameValue(row, want)) { counts.unchanged++; continue; }
          const data = { ...want, state: RosterState.ACTIVE, prevExists: false, prevShiftId: null, prevIsOff: false, reason: past ? reason : null, requestedById: null, requestedAt: null, updatedById: actor.id };
          ops.push(this.prisma.rosterEntry.upsert({ where, create: { employeeId: c.employeeId, date, ...data }, update: data }));
          counts.applied++;
        }
        effective.push({ employeeId: c.employeeId, date: c.date });
        continue;
      }

      // Manager/Supervisor on a past date: ask HR/Admin
      const ask = { reason, requestedById: actor.id, requestedAt: now, updatedById: actor.id };
      if (c.action === 'CLEAR') {
        if (!row || row.state === 'REMOVAL_PENDING') { counts.unchanged++; continue; }
        if (row.state === 'ACTIVE') {
          ops.push(this.prisma.rosterEntry.update({ where: { id: row.id }, data: { state: RosterState.REMOVAL_PENDING, ...ask } }));
          counts.removalPending++;
        } else if (row.prevExists) {
          // a waiting change becomes a request to clear the duty it would have replaced
          ops.push(this.prisma.rosterEntry.update({
            where: { id: row.id },
            data: { state: RosterState.REMOVAL_PENDING, shiftId: row.prevShiftId, isOff: row.prevIsOff, prevExists: false, prevShiftId: null, prevIsOff: false, ...ask },
          }));
          counts.removalPending++;
        } else {
          // a waiting new duty is simply withdrawn
          ops.push(this.prisma.rosterEntry.delete({ where: { id: row.id } }));
          counts.cleared++;
        }
        continue;
      }
      if (!row) {
        ops.push(this.prisma.rosterEntry.create({ data: { employeeId: c.employeeId, date, ...want, state: RosterState.PENDING, prevExists: false, ...ask } }));
        counts.pending++;
        continue;
      }
      const inEffect: Value | null = row.state === 'PENDING' ? (row.prevExists ? { shiftId: row.prevShiftId, isOff: row.prevIsOff } : null) : { shiftId: row.shiftId, isOff: row.isOff };
      if (row.state !== 'PENDING' && inEffect && sameValue(inEffect, want)) {
        if (row.state === 'REMOVAL_PENDING') {
          // asking for the duty that is already there: drop the removal request
          ops.push(this.prisma.rosterEntry.update({ where: { id: row.id }, data: { state: RosterState.ACTIVE, ...ask } }));
          counts.cleared++;
        } else counts.unchanged++;
        continue;
      }
      if (row.state === 'PENDING' && inEffect && sameValue(inEffect, want)) {
        // changed back to what is in effect: withdraw the request
        ops.push(this.prisma.rosterEntry.update({
          where: { id: row.id },
          data: { ...inEffect, state: RosterState.ACTIVE, prevExists: false, prevShiftId: null, prevIsOff: false, ...ask },
        }));
        counts.cleared++;
        continue;
      }
      const prev = row.state === 'PENDING'
        ? { prevExists: row.prevExists, prevShiftId: row.prevShiftId, prevIsOff: row.prevIsOff }
        : { prevExists: true, prevShiftId: row.shiftId, prevIsOff: row.isOff };
      ops.push(this.prisma.rosterEntry.update({ where: { id: row.id }, data: { ...want, state: RosterState.PENDING, ...prev, ...ask } }));
      counts.pending++;
    }

    if (ops.length) await this.prisma.$transaction(ops);
    if (ops.length) {
      const dates = dto.changes.map((c) => c.date).sort();
      await this.audit.log({
        userId: actor.id, action: 'ROSTER_SAVED', entity: 'RosterEntry', ip: actor.ip,
        details: {
          ...counts, from: dates[0], to: dates[dates.length - 1], employees: empIds.length, reason,
          changes: dto.changes.slice(0, 50).map((c) => ({ employeeId: c.employeeId, date: c.date, action: c.action, shiftId: c.shiftId ?? null })),
        } as Prisma.InputJsonValue,
      });
    }
    this.changed(effective, today);
    return { ...counts, message: this.saveMessage(counts) };
  }

  private saveMessage(c: { applied: number; cleared: number; pending: number; removalPending: number; unchanged: number }) {
    const parts: string[] = [];
    if (c.applied) parts.push(`${c.applied} day(s) saved`);
    if (c.cleared) parts.push(`${c.cleared} cleared`);
    if (c.pending) parts.push(`${c.pending} sent to HR for approval`);
    if (c.removalPending) parts.push(`${c.removalPending} removal(s) sent to HR for approval`);
    return parts.length ? `${parts.join(', ')}.` : 'Nothing changed.';
  }

  // ---------------------------------------------------------------- approvals

  /**
   * Pending requests the actor may decide. HR/Admin see all of them; another role given roster.approve
   * only sees its own scope (department; a Supervisor never a Manager) and never its own requests.
   */
  private async decidable(actor: AuthUser): Promise<Prisma.RosterEntryWhereInput> {
    const pending: Prisma.RosterEntryWhereInput = { state: { in: [RosterState.PENDING, RosterState.REMOVAL_PENDING] } };
    if (STAFF.includes(actor.role)) return pending;
    return { AND: [pending, { employee: await this.employees.scope(actor) }, { OR: [{ requestedById: null }, { requestedById: { not: actor.id } }] }] };
  }

  async approvals(actor: AuthUser, q: ApprovalsQuery) {
    const rows = await this.prisma.rosterEntry.findMany({
      where: { AND: [await this.decidable(actor), ...(q.departmentId ? [{ employee: { departmentId: q.departmentId } }] : [])] },
      include: REQUEST_INCLUDE,
      orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
      take: 1000,
    });
    const requesters = await this.names(rows.map((r) => r.requestedById));
    const prevShifts = new Map(
      (await this.prisma.shift.findMany({
        where: { id: { in: rows.map((r) => r.prevShiftId).filter((x): x is number => !!x) } },
        select: { id: true, name: true, code: true, startTime: true, endTime: true },
      })).map((s) => [s.id, s]),
    );
    return rows.map((r) => ({
      ...this.shapeEntry(r, requesters),
      kind: r.state === 'REMOVAL_PENDING' ? 'CLEAR' : r.prevExists ? 'CHANGE' : 'NEW',
      employee: { id: r.employee.id, name: r.employee.user.name, employeeId: r.employee.user.employeeId, department: r.employee.department },
      shift: r.shift,
      prevShift: r.prevShiftId ? prevShifts.get(r.prevShiftId) ?? null : null,
    }));
  }

  /**
   * Approve or reject requests by their exact row. A row that is gone, already settled, or changed
   * after the approver saw it is skipped and reported, never applied to another day.
   */
  async decide(actor: Actor, dto: DecideRosterDto) {
    const today = await this.today();
    const ids = [...new Set(dto.items.map((i) => i.id))];
    const rows = new Map((await this.prisma.rosterEntry.findMany({ where: { id: { in: ids } } })).map((r) => [r.id, r]));
    // rows outside the actor's scope, or the actor's own requests, are refused
    const allowed = new Set(
      (await this.prisma.rosterEntry.findMany({ where: { AND: [{ id: { in: ids } }, await this.decidable(actor)] }, select: { id: true } })).map((r) => r.id),
    );
    const result = { done: 0, alreadySettled: 0, changed: 0, notAllowed: 0 };
    const touched: { employeeId: number; date: string }[] = [];
    const pending: { employeeId: number; date: string }[] = [];
    const ops: Prisma.PrismaPromise<Prisma.BatchPayload>[] = [];
    for (const item of dto.items) {
      const r = rows.get(item.id);
      if (!r || r.state === 'ACTIVE') { result.alreadySettled++; continue; }
      if (item.at && new Date(item.at).getTime() !== r.updatedAt.getTime()) { result.changed++; continue; }
      rows.delete(item.id); // a repeated id is handled once
      if (!allowed.has(r.id)) { result.notAllowed++; continue; }
      // each write only applies if the row is still exactly what was read, so two approvers
      // (or an approve and a reject at once) never both apply
      const same = { id: r.id, state: r.state, updatedAt: r.updatedAt };
      const base = { reason: r.reason, requestedById: r.requestedById, updatedById: actor.id };
      let op: Prisma.PrismaPromise<Prisma.BatchPayload>;
      if (r.state === 'PENDING') {
        if (dto.approve) {
          op = this.prisma.rosterEntry.updateMany({ where: same, data: { ...base, state: RosterState.ACTIVE, prevExists: false, prevShiftId: null, prevIsOff: false } });
        } else if (r.prevExists) {
          op = this.prisma.rosterEntry.updateMany({
            where: same,
            data: { ...base, state: RosterState.ACTIVE, shiftId: r.prevShiftId, isOff: r.prevIsOff, prevExists: false, prevShiftId: null, prevIsOff: false },
          });
        } else {
          op = this.prisma.rosterEntry.deleteMany({ where: same });
        }
      } else if (dto.approve) {
        op = this.prisma.rosterEntry.deleteMany({ where: same });
      } else {
        op = this.prisma.rosterEntry.updateMany({ where: same, data: { ...base, state: RosterState.ACTIVE } });
      }
      ops.push(op);
      pending.push({ employeeId: r.employeeId, date: dateToYmd(r.date) });
    }
    if (ops.length) {
      const counts = (await this.prisma.$transaction(ops)) as Prisma.BatchPayload[];
      counts.forEach((c, i) => {
        if (c.count) { result.done++; touched.push(pending[i]); } else result.alreadySettled++;
      });
    }
    if (touched.length) {
      await this.audit.log({
        userId: actor.id, action: dto.approve ? 'ROSTER_APPROVED' : 'ROSTER_REJECTED', entity: 'RosterEntry', ip: actor.ip,
        details: { count: result.done, note: dto.note ?? null, days: touched.slice(0, 100) } as Prisma.InputJsonValue,
      });
    }
    // approved changes take effect; rejected ones leave what was in effect, so only approvals change attendance
    if (dto.approve && touched.length) this.changed(touched, today);
    const verb = dto.approve ? 'approved' : 'rejected';
    const extra = [result.alreadySettled && `${result.alreadySettled} already settled`, result.changed && `${result.changed} changed since you loaded them (reload and look again)`, result.notAllowed && `${result.notAllowed} not yours to decide (your own requests, or outside your department)`].filter(Boolean);
    return { ...result, message: `${result.done} ${verb}${extra.length ? `; ${extra.join(', ')}` : ''}.` };
  }

  /** Pending count for the nav badge and the roster stat card. */
  async pendingCount(actor: AuthUser) {
    return { pending: await this.prisma.rosterEntry.count({ where: await this.decidable(actor) }) };
  }
}

