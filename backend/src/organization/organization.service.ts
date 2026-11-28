import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { diff, uniqueConflict } from '../common/prisma-errors';
import { CreateDepartmentDto, CreateDesignationDto, UpdateCompanyDto, UpdateDepartmentDto, UpdateDesignationDto } from './dto';

export interface Actor {
  userId: number;
  ip?: string;
}

const DEPT_INCLUDE = {
  manager: { select: { id: true, user: { select: { name: true, employeeId: true } } } },
  designations: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
  _count: { select: { employees: { where: { status: 'ACTIVE' } } } },
} satisfies Prisma.DepartmentInclude;

const DESIG_INCLUDE = {
  departments: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
  _count: { select: { employees: { where: { status: 'ACTIVE' } } } },
} satisfies Prisma.DesignationInclude;

@Injectable()
export class OrganizationService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  // ------------------------------------------------------------- company

  async company() {
    return (
      (await this.prisma.company.findUnique({ where: { id: 1 } })) ??
      this.prisma.company.create({ data: { id: 1, name: 'Smart HRM Hospital' } })
    );
  }

  async updateCompany(dto: UpdateCompanyDto, actor: Actor) {
    if (dto.timeZone) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: dto.timeZone });
      } catch {
        throw new BadRequestException(`Unknown time zone "${dto.timeZone}". Use a name like Asia/Dhaka.`);
      }
    }
    const before = await this.company();
    const after = await this.prisma.company.update({ where: { id: 1 }, data: dto });
    await this.audit.log({
      userId: actor.userId, action: 'COMPANY_UPDATED', entity: 'Company', ip: actor.ip,
      details: { changes: diff(before, after, ['name', 'code', 'address', 'phone', 'email', 'website', 'timeZone', 'officeStart', 'officeEnd', 'workingDays']) } as Prisma.InputJsonValue,
    });
    return after;
  }

  // --------------------------------------------------------- departments

  departments() {
    return this.prisma.department.findMany({ orderBy: { name: 'asc' }, include: DEPT_INCLUDE });
  }

  private async department(id: number) {
    const d = await this.prisma.department.findUnique({ where: { id }, include: DEPT_INCLUDE });
    if (!d) throw new NotFoundException('Department not found');
    return d;
  }

  private async checkManager(managerId?: number | null) {
    if (!managerId) return;
    const m = await this.prisma.employee.findUnique({ where: { id: managerId } });
    if (!m || m.status !== 'ACTIVE') throw new BadRequestException('Department head must be an active employee');
  }

  /** Names are unique ignoring case and extra spaces. */
  private async uniqueName(model: 'department' | 'designation', name: string | undefined, selfId?: number) {
    if (!name) return;
    const hit = await (this.prisma[model] as any).findFirst({ where: { name: { equals: name, mode: 'insensitive' }, NOT: selfId ? { id: selfId } : undefined } });
    if (hit) throw new ConflictException(`A ${model} called "${hit.name}" already exists`);
  }

  private async checkIds(model: 'designation' | 'department', ids?: number[]) {
    if (!ids?.length) return;
    const count = await (this.prisma[model] as any).count({ where: { id: { in: ids } } });
    if (count !== ids.length) throw new BadRequestException(`Unknown ${model} in the list`);
  }

  async createDepartment(dto: CreateDepartmentDto, actor: Actor) {
    await this.uniqueName('department', dto.name);
    await this.checkIds('designation', dto.designationIds);
    await this.checkManager(dto.managerId);
    try {
      const d = await this.prisma.department.create({
        data: {
          name: dto.name, code: dto.code, description: dto.description, isActive: dto.isActive ?? true,
          managerId: dto.managerId ?? undefined,
          designations: dto.designationIds ? { connect: dto.designationIds.map((id) => ({ id })) } : undefined,
        },
        include: DEPT_INCLUDE,
      });
      await this.audit.log({ userId: actor.userId, action: 'DEPARTMENT_CREATED', entity: 'Department', ip: actor.ip, details: { id: d.id, name: d.name } });
      return d;
    } catch (e) {
      throw uniqueConflict(e, { name: 'department name', code: 'department code' });
    }
  }

  async updateDepartment(id: number, dto: UpdateDepartmentDto, actor: Actor) {
    const before = await this.department(id);
    await this.uniqueName('department', dto.name, id);
    await this.checkIds('designation', dto.designationIds);
    await this.checkManager(dto.managerId);
    // Unlinking a designation never changes people who already have it (plan 3.3).
    try {
      const after = await this.prisma.department.update({
        where: { id },
        data: {
          name: dto.name, code: dto.code, description: dto.description, isActive: dto.isActive,
          managerId: dto.managerId,
          designations: dto.designationIds ? { set: dto.designationIds.map((x) => ({ id: x })) } : undefined,
        },
        include: DEPT_INCLUDE,
      });
      const changes = diff(
        { ...before, designations: before.designations.map((x) => x.name), manager: before.manager?.user.name ?? null },
        { ...after, designations: after.designations.map((x) => x.name), manager: after.manager?.user.name ?? null },
        ['name', 'code', 'description', 'isActive', 'designations', 'manager'],
      );
      await this.audit.log({ userId: actor.userId, action: 'DEPARTMENT_UPDATED', entity: 'Department', ip: actor.ip, details: { id, changes } as Prisma.InputJsonValue });
      return after;
    } catch (e) {
      throw uniqueConflict(e, { name: 'department name', code: 'department code' });
    }
  }

  async deleteDepartment(id: number, actor: Actor) {
    const d = await this.department(id);
    const employees = await this.prisma.employee.count({ where: { departmentId: id } });
    if (employees) throw new ConflictException(`${employees} employee(s) belong to this department. Move them first, or mark the department inactive.`);
    await this.prisma.department.delete({ where: { id } });
    await this.audit.log({ userId: actor.userId, action: 'DEPARTMENT_DELETED', entity: 'Department', ip: actor.ip, details: { id, name: d.name } });
    return { message: `Department "${d.name}" deleted` };
  }

  // -------------------------------------------------------- designations

  designations() {
    return this.prisma.designation.findMany({ orderBy: { name: 'asc' }, include: DESIG_INCLUDE });
  }

  private async designation(id: number) {
    const d = await this.prisma.designation.findUnique({ where: { id }, include: DESIG_INCLUDE });
    if (!d) throw new NotFoundException('Designation not found');
    return d;
  }

  async createDesignation(dto: CreateDesignationDto, actor: Actor) {
    await this.uniqueName('designation', dto.name);
    await this.checkIds('department', dto.departmentIds);
    try {
      const d = await this.prisma.designation.create({
        data: {
          name: dto.name, description: dto.description, isActive: dto.isActive ?? true,
          departments: dto.departmentIds ? { connect: dto.departmentIds.map((id) => ({ id })) } : undefined,
        },
        include: DESIG_INCLUDE,
      });
      await this.audit.log({ userId: actor.userId, action: 'DESIGNATION_CREATED', entity: 'Designation', ip: actor.ip, details: { id: d.id, name: d.name } });
      return d;
    } catch (e) {
      throw uniqueConflict(e, { name: 'designation name' });
    }
  }

  async updateDesignation(id: number, dto: UpdateDesignationDto, actor: Actor) {
    const before = await this.designation(id);
    await this.uniqueName('designation', dto.name, id);
    await this.checkIds('department', dto.departmentIds);
    try {
      const after = await this.prisma.designation.update({
        where: { id },
        data: {
          name: dto.name, description: dto.description, isActive: dto.isActive,
          departments: dto.departmentIds ? { set: dto.departmentIds.map((x) => ({ id: x })) } : undefined,
        },
        include: DESIG_INCLUDE,
      });
      const changes = diff(
        { ...before, departments: before.departments.map((x) => x.name) },
        { ...after, departments: after.departments.map((x) => x.name) },
        ['name', 'description', 'isActive', 'departments'],
      );
      await this.audit.log({ userId: actor.userId, action: 'DESIGNATION_UPDATED', entity: 'Designation', ip: actor.ip, details: { id, changes } as Prisma.InputJsonValue });
      return after;
    } catch (e) {
      throw uniqueConflict(e, { name: 'designation name' });
    }
  }

  async deleteDesignation(id: number, actor: Actor) {
    const d = await this.designation(id);
    const employees = await this.prisma.employee.count({ where: { designationId: id } });
    if (employees) throw new ConflictException(`${employees} employee(s) hold this designation, so it cannot be deleted. Set it to Inactive instead.`);
    await this.prisma.designation.delete({ where: { id } });
    await this.audit.log({ userId: actor.userId, action: 'DESIGNATION_DELETED', entity: 'Designation', ip: actor.ip, details: { id, name: d.name } });
    return { message: `Designation "${d.name}" deleted` };
  }
}
