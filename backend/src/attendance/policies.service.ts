import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AttendancePolicy, PolicyKind, Prisma, ResetMode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { diff } from '../common/prisma-errors';
import { addDays, dateToYmd, ymdToDate } from '../common/tz';
import { CreatePolicyDto, UpdatePolicyDto } from './policies.dto';

type Actor = { userId: number; ip?: string };
const RULES = ['windowUnit', 'windowLength', 'freeCount', 'perAbsent', 'resetMode', 'resetDays', 'appliesToAll', 'departmentIds', 'designationIds', 'employeeIds', 'exceptEmployeeIds'] as const;
const shape = (p: AttendancePolicy) => ({ ...p, effectiveFrom: dateToYmd(p.effectiveFrom), effectiveTo: p.effectiveTo ? dateToYmd(p.effectiveTo) : null });

/**
 * Grace and late policies with versions. Changing the rules of a policy that already caused
 * policy absent days starts a new version from a chosen date; nothing is applied to the past
 * automatically (HR uses Recalculate from date).
 */
@Injectable()
export class PoliciesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private series = (p: AttendancePolicy) => p.seriesId ?? p.id;

  async list() {
    const all = await this.prisma.attendancePolicy.findMany({ orderBy: [{ kind: 'asc' }, { name: 'asc' }, { version: 'desc' }], include: { _count: { select: { absences: true } } } });
    const latest = all.filter((p) => !p.effectiveTo);
    return latest.map((p) => {
      const versions = all.filter((v) => this.series(v) === this.series(p));
      return {
        ...shape(p),
        absences: versions.reduce((n, v) => n + v._count.absences, 0),
        versions: versions.map((v) => ({ id: v.id, version: v.version, effectiveFrom: dateToYmd(v.effectiveFrom), effectiveTo: v.effectiveTo ? dateToYmd(v.effectiveTo) : null, perAbsent: v.perAbsent, freeCount: v.freeCount })),
      };
    });
  }

  private async get(id: number) {
    const p = await this.prisma.attendancePolicy.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Policy not found');
    return p;
  }

  private check(f: { kind: PolicyKind; resetMode: ResetMode; resetDays: number | null; appliesToAll: boolean; departmentIds: number[]; designationIds: number[]; employeeIds: number[] }) {
    if (f.resetMode === ResetMode.EVERY_N_DAYS && !f.resetDays) throw new BadRequestException('Give the number of days between resets');
    if (!f.appliesToAll && !f.departmentIds.length && !f.designationIds.length && !f.employeeIds.length) {
      throw new BadRequestException('Choose who the policy covers: everyone, or some departments, designations or employees');
    }
  }

  async create(dto: CreatePolicyDto, actor: Actor) {
    if (dto.kind === PolicyKind.LATE && dto.freeCount) throw new BadRequestException('Free arrivals are for grace policies only');
    const data = {
      name: dto.name, kind: dto.kind, isActive: dto.isActive ?? true, effectiveFrom: ymdToDate(dto.effectiveFrom),
      windowUnit: dto.windowUnit ?? 'MONTHS', windowLength: dto.windowLength ?? 1,
      freeCount: dto.kind === PolicyKind.GRACE ? dto.freeCount ?? 0 : 0,
      perAbsent: dto.perAbsent ?? 3, resetMode: dto.resetMode ?? 'WINDOW',
      resetDays: dto.resetMode === ResetMode.EVERY_N_DAYS ? dto.resetDays ?? null : null,
      appliesToAll: dto.appliesToAll ?? true, departmentIds: dto.departmentIds ?? [], designationIds: dto.designationIds ?? [],
      employeeIds: dto.employeeIds ?? [], exceptEmployeeIds: dto.exceptEmployeeIds ?? [],
    } satisfies Prisma.AttendancePolicyCreateInput;
    this.check(data);
    const p = await this.prisma.attendancePolicy.create({ data });
    await this.audit.log({ userId: actor.userId, action: 'POLICY_CREATED', entity: 'AttendancePolicy', ip: actor.ip, details: { id: p.id, name: p.name, kind: p.kind, effectiveFrom: dto.effectiveFrom } });
    return shape(p);
  }

  async update(id: number, dto: UpdatePolicyDto, actor: Actor) {
    const cur = await this.get(id);
    if (cur.effectiveTo) throw new BadRequestException('This is an old version. Edit the current version of the policy.');
    if (cur.kind === PolicyKind.LATE && dto.freeCount) throw new BadRequestException('Free arrivals are for grace policies only');
    const merged = {
      kind: cur.kind,
      windowUnit: dto.windowUnit ?? cur.windowUnit, windowLength: dto.windowLength ?? cur.windowLength,
      freeCount: cur.kind === PolicyKind.GRACE ? dto.freeCount ?? cur.freeCount : 0,
      perAbsent: dto.perAbsent ?? cur.perAbsent, resetMode: dto.resetMode ?? cur.resetMode,
      resetDays: (dto.resetMode ?? cur.resetMode) === ResetMode.EVERY_N_DAYS ? (dto.resetDays === undefined ? cur.resetDays : dto.resetDays) : null,
      appliesToAll: dto.appliesToAll ?? cur.appliesToAll, departmentIds: dto.departmentIds ?? cur.departmentIds,
      designationIds: dto.designationIds ?? cur.designationIds, employeeIds: dto.employeeIds ?? cur.employeeIds,
      exceptEmployeeIds: dto.exceptEmployeeIds ?? cur.exceptEmployeeIds,
    };
    this.check(merged);
    const ruleChanges = diff(cur, { ...cur, ...merged }, [...RULES]);
    const sid = this.series(cur);
    const counted = await this.prisma.policyAbsence.count({ where: { policy: { OR: [{ id: sid }, { seriesId: sid }] } } });

    if (Object.keys(ruleChanges).length && counted) {
      // the policy already made absent days: keep that history, start a new version
      if (!dto.newVersionFrom) {
        throw new ConflictException('This policy has already counted arrivals. Choose the date the new rules start from (newVersionFrom).');
      }
      if (dto.newVersionFrom <= dateToYmd(cur.effectiveFrom)) throw new BadRequestException('The new version must start after the current version started');
      const next = await this.prisma.$transaction(async (tx) => {
        await tx.attendancePolicy.update({ where: { id }, data: { effectiveTo: ymdToDate(addDays(dto.newVersionFrom!, -1)) } });
        return tx.attendancePolicy.create({
          data: { ...merged, name: dto.name ?? cur.name, isActive: cur.isActive, seriesId: sid, version: cur.version + 1, effectiveFrom: ymdToDate(dto.newVersionFrom!) },
        });
      });
      await this.audit.log({ userId: actor.userId, action: 'POLICY_VERSION_CREATED', entity: 'AttendancePolicy', ip: actor.ip, details: { id: next.id, previousId: id, from: dto.newVersionFrom, changes: ruleChanges } as Prisma.InputJsonValue });
      return { ...shape(next), message: `Version ${next.version} starts on ${dto.newVersionFrom}. Earlier days keep the old rules; use Recalculate from date to apply it to days already processed.` };
    }

    if (dto.effectiveFrom && counted) throw new BadRequestException('The start date cannot change after the policy counted arrivals. Change the rules to start a new version instead.');
    const after = await this.prisma.attendancePolicy.update({
      where: { id },
      data: { ...merged, name: dto.name, effectiveFrom: dto.effectiveFrom ? ymdToDate(dto.effectiveFrom) : undefined },
    });
    if (dto.name) await this.prisma.attendancePolicy.updateMany({ where: { OR: [{ id: sid }, { seriesId: sid }] }, data: { name: dto.name } });
    await this.audit.log({
      userId: actor.userId, action: 'POLICY_UPDATED', entity: 'AttendancePolicy', ip: actor.ip,
      details: { id, changes: diff(cur, after, ['name', 'effectiveFrom', ...RULES]) } as Prisma.InputJsonValue,
    });
    return { ...shape(after), message: 'Policy saved. It applies to days processed from now on; use Recalculate from date for earlier days.' };
  }

  async setActive(id: number, isActive: boolean, actor: Actor) {
    const cur = await this.get(id);
    const sid = this.series(cur);
    await this.prisma.attendancePolicy.updateMany({ where: { OR: [{ id: sid }, { seriesId: sid }] }, data: { isActive } });
    await this.audit.log({ userId: actor.userId, action: isActive ? 'POLICY_ACTIVATED' : 'POLICY_DEACTIVATED', entity: 'AttendancePolicy', ip: actor.ip, details: { id, name: cur.name } });
    return { message: `Policy "${cur.name}" ${isActive ? 'activated' : 'deactivated'}.` };
  }

  async remove(id: number, actor: Actor) {
    const cur = await this.get(id);
    const sid = this.series(cur);
    const counted = await this.prisma.policyAbsence.count({ where: { policy: { OR: [{ id: sid }, { seriesId: sid }] } } });
    if (counted) throw new ConflictException('This policy has already made policy absent days. Deactivate it instead.');
    await this.prisma.attendancePolicy.deleteMany({ where: { OR: [{ id: sid }, { seriesId: sid }] } });
    await this.audit.log({ userId: actor.userId, action: 'POLICY_DELETED', entity: 'AttendancePolicy', ip: actor.ip, details: { id, name: cur.name } });
    return { message: `Policy "${cur.name}" deleted.` };
  }
}
