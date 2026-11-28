import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Shift, ShiftType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { diff, uniqueConflict } from '../common/prisma-errors';
import { CreateShiftDto, UpdateShiftDto } from './dto';

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Scheduled work minutes of a fixed shift; overnight shifts wrap past midnight. */
export function shiftMinutes(s: Pick<Shift, 'type' | 'startTime' | 'endTime' | 'requiredMinutes' | 'breakMinutes'>) {
  if (s.type === ShiftType.FLEXIBLE) return s.requiredMinutes ?? 0;
  if (!s.startTime || !s.endTime) return 0;
  let m = toMin(s.endTime) - toMin(s.startTime);
  if (m <= 0) m += 24 * 60;
  return Math.max(0, m - s.breakMinutes);
}

const LABELS = { name: 'shift name', code: 'shift code' };
const INCLUDE = {
  department: { select: { id: true, name: true } },
  _count: { select: { employees: { where: { status: 'ACTIVE' } } } },
} satisfies Prisma.ShiftInclude;

@Injectable()
export class ShiftsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async list() {
    const rows = await this.prisma.shift.findMany({ orderBy: { name: 'asc' }, include: INCLUDE });
    return rows.map((s) => ({ ...s, workMinutes: shiftMinutes(s), overnight: this.overnight(s) }));
  }

  private overnight(s: Pick<Shift, 'type' | 'startTime' | 'endTime'>) {
    return s.type === ShiftType.FIXED && !!s.startTime && !!s.endTime && toMin(s.endTime) <= toMin(s.startTime);
  }

  private async get(id: number) {
    const s = await this.prisma.shift.findUnique({ where: { id }, include: INCLUDE });
    if (!s) throw new NotFoundException('Shift not found');
    return s;
  }

  /** Rules that depend on more than one field. */
  private validate(s: { type: ShiftType; startTime?: string | null; endTime?: string | null; requiredMinutes?: number | null; breakMinutes: number }) {
    if (s.type === ShiftType.FIXED) {
      if (!s.startTime || !s.endTime) throw new BadRequestException('A fixed shift needs a start time and an end time');
      if (s.startTime === s.endTime) throw new BadRequestException('Start and end time cannot be the same');
      if (shiftMinutes({ ...s, startTime: s.startTime, endTime: s.endTime, requiredMinutes: null }) <= 0) {
        throw new BadRequestException('The break is longer than the shift');
      }
    } else {
      if (!s.requiredMinutes) throw new BadRequestException('A flexible shift needs the required working minutes per day');
      if (!!s.startTime !== !!s.endTime) throw new BadRequestException('Give both the earliest start and the latest end, or neither');
    }
  }

  async create(dto: CreateShiftDto, actor: { userId: number; ip?: string }) {
    const data = {
      name: dto.name,
      code: dto.code,
      type: dto.type ?? ShiftType.FIXED,
      startTime: dto.startTime ?? null,
      endTime: dto.endTime ?? null,
      requiredMinutes: dto.type === ShiftType.FLEXIBLE ? dto.requiredMinutes ?? null : null,
      // flexible shifts have no grace or late rules
      graceMinutes: dto.type === ShiftType.FLEXIBLE ? 0 : dto.graceMinutes ?? 0,
      breakMinutes: dto.breakMinutes ?? 0,
      overtimeAfterMinutes: dto.overtimeAfterMinutes ?? 0,
      departmentId: dto.departmentId ?? null,
      weeklyOffDays: [...(dto.weeklyOffDays ?? [])].sort(),
      isActive: dto.isActive ?? true,
    };
    this.validate(data);
    await this.checkDepartment(data.departmentId);
    try {
      const s = await this.prisma.shift.create({ data });
      await this.audit.log({ userId: actor.userId, action: 'SHIFT_CREATED', entity: 'Shift', ip: actor.ip, details: { id: s.id, name: s.name, type: s.type } });
      return s;
    } catch (e) {
      throw uniqueConflict(e, LABELS);
    }
  }

  private async checkDepartment(id?: number | null) {
    if (id && !(await this.prisma.department.findUnique({ where: { id } }))) throw new BadRequestException('Department not found');
  }

  async update(id: number, dto: UpdateShiftDto, actor: { userId: number; ip?: string }) {
    const before = await this.get(id);
    const merged = {
      type: dto.type ?? before.type,
      startTime: dto.startTime === undefined ? before.startTime : dto.startTime,
      endTime: dto.endTime === undefined ? before.endTime : dto.endTime,
      requiredMinutes: dto.requiredMinutes === undefined ? before.requiredMinutes : dto.requiredMinutes,
      breakMinutes: dto.breakMinutes ?? before.breakMinutes,
    };
    if (merged.type === ShiftType.FIXED) merged.requiredMinutes = null;
    this.validate(merged);
    await this.checkDepartment(dto.departmentId);
    if (dto.departmentId) {
      const elsewhere = await this.prisma.employee.count({ where: { shiftId: id, status: 'ACTIVE', NOT: { departmentId: dto.departmentId } } });
      if (elsewhere) throw new ConflictException(`${elsewhere} employee(s) outside that department use this shift`);
    }
    try {
      const after = await this.prisma.shift.update({
        where: { id },
        data: {
          ...merged,
          name: dto.name,
          code: dto.code,
          graceMinutes: merged.type === ShiftType.FLEXIBLE ? 0 : dto.graceMinutes,
          overtimeAfterMinutes: dto.overtimeAfterMinutes,
          departmentId: dto.departmentId,
          weeklyOffDays: dto.weeklyOffDays ? [...dto.weeklyOffDays].sort() : undefined,
          isActive: dto.isActive,
        },
      });
      const changes = diff(before, after, ['name', 'code', 'type', 'startTime', 'endTime', 'requiredMinutes', 'graceMinutes', 'breakMinutes', 'overtimeAfterMinutes', 'weeklyOffDays', 'departmentId', 'isActive']);
      await this.audit.log({
        userId: actor.userId,
        action: changes.type ? 'SHIFT_TYPE_CHANGED' : 'SHIFT_UPDATED',
        entity: 'Shift',
        ip: actor.ip,
        details: { id, changes } as Prisma.InputJsonValue,
      });
      return after;
    } catch (e) {
      throw uniqueConflict(e, LABELS);
    }
  }

  async remove(id: number, actor: { userId: number; ip?: string }) {
    const s = await this.get(id);
    const n = await this.prisma.employee.count({ where: { shiftId: id } });
    if (n) throw new ConflictException(`${n} employee(s) use this shift. Assign them another shift first, or mark it inactive.`);
    const r = await this.prisma.rosterEntry.count({ where: { OR: [{ shiftId: id }, { prevShiftId: id }] } });
    if (r) throw new ConflictException(`This shift is used on ${r} roster day(s). Mark it inactive instead, so the roster history stays.`);
    await this.prisma.shift.delete({ where: { id } });
    await this.audit.log({ userId: actor.userId, action: 'SHIFT_DELETED', entity: 'Shift', ip: actor.ip, details: { id, name: s.name } });
    return { message: `Shift "${s.name}" deleted` };
  }
}
