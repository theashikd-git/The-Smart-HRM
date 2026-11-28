import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ApproverType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { diff, uniqueConflict } from '../common/prisma-errors';
import { LeaveTypeDto, SavePoliciesDto, SaveWorkflowDto, UpdateLeaveTypeDto } from './dto';

type Actor = { userId: number; ip?: string };
const LABELS = { name: 'leave type name', code: 'leave type code' };

/** Leave types, the leave policy (per employee category) and department approval chains. */
@Injectable()
export class LeaveSetupService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  types() {
    return this.prisma.leaveType.findMany({ orderBy: { id: 'asc' } });
  }

  async createType(dto: LeaveTypeDto, actor: Actor) {
    try {
      const t = await this.prisma.leaveType.create({
        data: { ...dto, code: dto.code ?? null, isPaid: dto.kind === 'UNPAID' ? false : dto.isPaid ?? true },
      });
      await this.audit.log({ userId: actor.userId, action: 'LEAVE_TYPE_CREATED', entity: 'LeaveType', ip: actor.ip, details: { id: t.id, name: t.name, kind: t.kind } });
      return t;
    } catch (e) {
      throw uniqueConflict(e, LABELS);
    }
  }

  async updateType(id: number, dto: UpdateLeaveTypeDto, actor: Actor) {
    const before = await this.prisma.leaveType.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Leave type not found');
    try {
      const after = await this.prisma.leaveType.update({ where: { id }, data: { ...dto, isPaid: before.kind === 'UNPAID' ? false : dto.isPaid } });
      await this.audit.log({
        userId: actor.userId, action: 'LEAVE_TYPE_UPDATED', entity: 'LeaveType', ip: actor.ip,
        details: { id, changes: diff(before, after, ['name', 'code', 'isPaid', 'requiresDocument', 'allowHalfDay', 'isActive']) } as Prisma.InputJsonValue,
      });
      return after;
    } catch (e) {
      throw uniqueConflict(e, LABELS);
    }
  }

  async policies() {
    const rows = await this.prisma.leavePolicy.findMany({ orderBy: [{ leaveTypeId: 'asc' }, { category: 'asc' }] });
    return rows.map((r) => ({ ...r, daysPerYear: Number(r.daysPerYear), maxCarryForward: Number(r.maxCarryForward) }));
  }

  /** Saves the whole matrix of cells sent; 0 days removes the entitlement. */
  async savePolicies(dto: SavePoliciesDto, actor: Actor) {
    const typeIds = new Set((await this.prisma.leaveType.findMany({ select: { id: true } })).map((t) => t.id));
    for (const c of dto.cells) {
      if (!typeIds.has(c.leaveTypeId)) throw new BadRequestException('Unknown leave type');
      if (c.carryForward && (c.maxCarryForward ?? 0) <= 0) throw new BadRequestException('Give the most days that can carry forward');
    }
    const before = await this.policies();
    await this.prisma.$transaction(dto.cells.map((c) =>
      c.daysPerYear > 0
        ? this.prisma.leavePolicy.upsert({
            where: { leaveTypeId_category: { leaveTypeId: c.leaveTypeId, category: c.category } },
            update: { daysPerYear: c.daysPerYear, carryForward: !!c.carryForward, maxCarryForward: c.carryForward ? c.maxCarryForward ?? 0 : 0 },
            create: { leaveTypeId: c.leaveTypeId, category: c.category, daysPerYear: c.daysPerYear, carryForward: !!c.carryForward, maxCarryForward: c.carryForward ? c.maxCarryForward ?? 0 : 0 },
          })
        : this.prisma.leavePolicy.deleteMany({ where: { leaveTypeId: c.leaveTypeId, category: c.category } }),
    ));
    const after = await this.policies();
    const key = (r: { leaveTypeId: number; category: string }) => `${r.leaveTypeId}:${r.category}`;
    const changes = dto.cells
      .map((c) => ({ c, b: before.find((x) => key(x) === key(c)), a: after.find((x) => key(x) === key(c)) }))
      .filter(({ a, b }) => JSON.stringify([a?.daysPerYear, a?.carryForward, a?.maxCarryForward]) !== JSON.stringify([b?.daysPerYear, b?.carryForward, b?.maxCarryForward]))
      .map(({ c, a, b }) => ({ leaveTypeId: c.leaveTypeId, category: c.category, from: b ? [b.daysPerYear, b.carryForward, b.maxCarryForward] : null, to: a ? [a.daysPerYear, a.carryForward, a.maxCarryForward] : null }));
    if (changes.length) await this.audit.log({ userId: actor.userId, action: 'LEAVE_POLICY_UPDATED', entity: 'LeavePolicy', ip: actor.ip, details: { changes } as Prisma.InputJsonValue });
    return after;
  }

  async workflows() {
    const depts = await this.prisma.department.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, isActive: true, leaveTiers: { orderBy: { level: 'asc' } } } });
    const users = await this.prisma.user.findMany({ where: { id: { in: depts.flatMap((d) => d.leaveTiers.map((t) => t.userId ?? 0)) } }, select: { id: true, name: true, employeeId: true } });
    return depts.map((d) => ({
      ...d,
      leaveTiers: d.leaveTiers.map((t) => ({ ...t, user: users.find((u) => u.id === t.userId) ?? null })),
    }));
  }

  async saveWorkflow(departmentId: number, dto: SaveWorkflowDto, actor: Actor) {
    const dept = await this.prisma.department.findUnique({ where: { id: departmentId }, include: { leaveTiers: true } });
    if (!dept) throw new NotFoundException('Department not found');
    for (const t of dto.tiers) {
      if (t.type === ApproverType.USER) {
        if (!t.userId) throw new BadRequestException('Choose the person for each "specific person" tier');
        const u = await this.prisma.user.findUnique({ where: { id: t.userId } });
        if (!u || !u.isActive) throw new BadRequestException('The chosen approver cannot sign in');
        if (u.role === 'EMPLOYEE') throw new BadRequestException(`${u.name} is an Employee; approvers must be a Supervisor, Manager, Director, HR or Admin`);
      }
    }
    if (dto.tiers.filter((t) => t.type === 'REPORTS_TO').length > 1) throw new ConflictException('Use "reporting superior" only once');
    await this.prisma.$transaction([
      this.prisma.leaveApprovalTier.deleteMany({ where: { departmentId } }),
      this.prisma.leaveApprovalTier.createMany({
        data: dto.tiers.map((t, i) => ({ departmentId, level: i + 1, type: t.type, userId: t.type === 'USER' ? t.userId! : null })),
      }),
    ]);
    await this.audit.log({
      userId: actor.userId, action: 'LEAVE_WORKFLOW_UPDATED', entity: 'Department', ip: actor.ip,
      details: { departmentId, from: dept.leaveTiers.map((t) => [t.level, t.type, t.userId]), to: dto.tiers.map((t, i) => [i + 1, t.type, t.userId ?? null]) } as Prisma.InputJsonValue,
    });
    return (await this.workflows()).find((d) => d.id === departmentId);
  }
}
