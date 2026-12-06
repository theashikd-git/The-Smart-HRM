import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { DevicesService } from '../devices/devices.service';
import { AuthUser } from '../common/current-user.decorator';
import { nextEmployeeId } from '../common/employee-id';
import { initialLogin, temporaryPassword } from '../common/passwords';
import { diff, uniqueConflict } from '../common/prisma-errors';
import { CreateEmployeeDto, ListEmployeesQuery, ResignDto, UpdateEmployeeDto } from './dto';

const INCLUDE = {
  user: { select: { id: true, name: true, employeeId: true, role: true, isActive: true, mustChangePassword: true } },
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, name: true } },
  shift: { select: { id: true, name: true, type: true, startTime: true, endTime: true } },
  reportsTo: { select: { id: true, user: { select: { name: true, employeeId: true } } } },
} satisfies Prisma.EmployeeInclude;

type EmployeeRow = Prisma.EmployeeGetPayload<{ include: typeof INCLUDE }>;

const LABELS = { employeeId: 'Employee ID', deviceUserId: 'device user ID', nationalId: 'national ID' };
const SENSITIVE = ['salary', 'policyExemptReason', 'nationalId', 'address', 'dateOfBirth', 'personalEmail', 'emergencyContactName', 'emergencyContactPhone', 'maritalStatus', 'rfidCard'] as const;

const day = (v?: string | null) => (v ? new Date(`${v.slice(0, 10)}T00:00:00.000Z`) : v === null ? null : undefined);

@Injectable()
export class EmployeesService {
  constructor(private prisma: PrismaService, private audit: AuditService, private devices: DevicesService) {}

  // ------------------------------------------------------------ visibility

  /**
   * Who may see whom (enforced here, not only in the UI):
   * HR/Admin/Director: everyone. Manager: own department, not the Director.
   * Supervisor: own department, never a Manager or Director. Employee: only themselves.
   */
  async scope(actor: AuthUser): Promise<Prisma.EmployeeWhereInput> {
    if (actor.role === Role.ADMIN || actor.role === Role.HR || actor.role === Role.DIRECTOR) return {};
    if (actor.role === Role.MANAGER || actor.role === Role.SUPERVISOR) {
      const me = await this.prisma.employee.findUnique({ where: { userId: actor.id }, select: { departmentId: true } });
      if (!me?.departmentId) return { userId: actor.id };
      const hidden: Role[] = actor.role === Role.SUPERVISOR ? [Role.MANAGER, Role.DIRECTOR] : [Role.DIRECTOR];
      return { OR: [{ userId: actor.id }, { departmentId: me.departmentId, user: { role: { notIn: hidden } } }] };
    }
    return { userId: actor.id };
  }

  /** Salary and private details are for HR/Admin, or the employee themselves. */
  private shape(e: EmployeeRow, actor: AuthUser) {
    const full = actor.role === Role.ADMIN || actor.role === Role.HR || e.userId === actor.id;
    const out: Record<string, unknown> = {
      ...e,
      salary: e.salary === null ? null : Number(e.salary),
      employeeId: e.user.employeeId,
      name: e.user.name,
      role: e.user.role,
    };
    if (!full) for (const k of SENSITIVE) delete out[k];
    return out;
  }

  async list(q: ListEmployeesQuery, actor: AuthUser) {
    const where: Prisma.EmployeeWhereInput = { AND: [await this.scope(actor)] };
    const and = where.AND as Prisma.EmployeeWhereInput[];
    const status = q.status ?? 'ACTIVE';
    if (status !== 'ALL') and.push({ status });
    if (q.departmentId) and.push({ departmentId: q.departmentId });
    if (q.search) {
      const s = q.search;
      and.push({
        OR: [
          { user: { name: { contains: s, mode: 'insensitive' } } },
          { user: { employeeId: { contains: s } } },
          { phone: { contains: s } },
          { deviceUserId: s },
        ],
      });
    }
    const rows = await this.prisma.employee.findMany({ where, include: INCLUDE, orderBy: { user: { employeeId: 'asc' } }, take: 1000 });
    return rows.map((e) => this.shape(e, actor));
  }

  async get(id: number, actor: AuthUser) {
    const e = await this.prisma.employee.findFirst({ where: { AND: [{ id }, await this.scope(actor)] }, include: INCLUDE });
    if (!e) throw new NotFoundException('Employee not found');
    return this.shape(e, actor);
  }

  async me(actor: AuthUser) {
    const e = await this.prisma.employee.findUnique({ where: { userId: actor.id }, include: INCLUDE });
    if (!e) throw new NotFoundException('No employee profile for this account');
    return this.shape(e, actor);
  }

  async nextId() {
    const ids = await this.prisma.user.findMany({ where: { employeeId: { not: null } }, select: { employeeId: true } });
    const devIds = await this.prisma.employee.findMany({ select: { deviceUserId: true } });
    let next = nextEmployeeId(ids.map((x) => x.employeeId));
    // the default device user ID equals the Employee ID, so skip any taken one
    const taken = new Set(devIds.map((d) => d.deviceUserId));
    while (taken.has(next)) next = String(Number(next) + 1).padStart(next.length, '0');
    return { employeeId: next };
  }

  // ------------------------------------------------------------ validation

  private async checkLinks(
    v: { departmentId?: number | null; designationId?: number | null; shiftId?: number | null; reportsToId?: number | null; keepDesignationId?: boolean },
    selfId?: number,
  ) {
    if (v.departmentId) {
      const d = await this.prisma.department.findUnique({ where: { id: v.departmentId } });
      if (!d) throw new BadRequestException('Department not found');
    }
    if (v.designationId) {
      const g = await this.prisma.designation.findUnique({ where: { id: v.designationId }, include: { departments: { select: { id: true } } } });
      if (!g) throw new BadRequestException('Designation not found');
      if (!g.isActive && !v.keepDesignationId) throw new BadRequestException(`"${g.name}" is inactive`);
      if (v.departmentId && !v.keepDesignationId && !g.departments.some((d) => d.id === v.departmentId)) {
        throw new BadRequestException(`"${g.name}" is not a designation of the chosen department`);
      }
    }
    if (v.shiftId) {
      const sh = await this.prisma.shift.findUnique({ where: { id: v.shiftId } });
      if (!sh) throw new BadRequestException('Shift not found');
      if (sh.departmentId && v.departmentId && sh.departmentId !== v.departmentId) {
        throw new BadRequestException(`Shift "${sh.name}" belongs to another department`);
      }
    }
    if (v.reportsToId) {
      if (v.reportsToId === selfId) throw new BadRequestException('An employee cannot report to themselves');
      const r = await this.prisma.employee.findUnique({ where: { id: v.reportsToId } });
      if (!r || r.status !== 'ACTIVE') throw new BadRequestException('Reporting superior not found or not active');
    }
  }

  // ------------------------------------------------------------- changes

  /**
   * Loads an employee the actor may change: inside the actor's data scope, and
   * never an Administrator's profile unless the actor is an Administrator
   * (only an Administrator changes Administrator accounts).
   */
  private async target<T extends Prisma.EmployeeInclude>(id: number, actor: AuthUser, include: T) {
    const e = await this.prisma.employee.findFirst({ where: { AND: [{ id }, await this.scope(actor)] }, include });
    if (!e) throw new NotFoundException('Employee not found');
    const u = await this.prisma.user.findUnique({ where: { id: e.userId }, select: { role: true } });
    if (u?.role === Role.ADMIN && actor.role !== Role.ADMIN) {
      throw new ForbiddenException('Only an Administrator can change an Administrator account');
    }
    return e as Prisma.EmployeeGetPayload<{ include: T }>;
  }

  /** At least one active Administrator must remain. */
  private async assertNotLastAdmin(userId: number) {
    const others = await this.prisma.user.count({ where: { role: Role.ADMIN, isActive: true, id: { not: userId } } });
    if (others === 0) throw new BadRequestException('At least one active Administrator must remain');
  }

  async create(dto: CreateEmployeeDto, actor: AuthUser, ip?: string) {
    await this.checkLinks(dto);
    const employeeId = dto.employeeId ?? (await this.nextId()).employeeId;
    // Every new employee gets a login at once: username and first password are
    // both the Employee ID, and the password must be changed at first sign-in.
    const login = await initialLogin(employeeId);
    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            name: dto.name,
            employeeId,
            role: dto.role ?? Role.EMPLOYEE,
            ...login,
          },
        });
        return tx.employee.create({
          data: {
            userId: user.id,
            departmentId: dto.departmentId,
            designationId: dto.designationId,
            shiftId: dto.shiftId,
            reportsToId: dto.reportsToId,
            gender: dto.gender,
            dateOfBirth: day(dto.dateOfBirth),
            bloodGroup: dto.bloodGroup,
            maritalStatus: dto.maritalStatus,
            nationalId: dto.nationalId,
            phone: dto.phone,
            personalEmail: dto.personalEmail,
            address: dto.address,
            emergencyContactName: dto.emergencyContactName,
            emergencyContactPhone: dto.emergencyContactPhone,
            hiredDate: day(dto.hiredDate)!,
            deviceUserId: dto.deviceUserId ?? employeeId,
            rfidCard: dto.rfidCard,
            policyExempt: dto.policyExempt ?? false,
            policyExemptUntil: dto.policyExempt ? day(dto.policyExemptUntil) : undefined,
            policyExemptReason: dto.policyExempt ? dto.policyExemptReason : undefined,
            employmentType: dto.employmentType,
            leaveCategory: dto.leaveCategory,
            trialEndDate: day(dto.trialEndDate),
            salary: dto.salary,
          },
          include: INCLUDE,
        });
      });
    } catch (e) {
      throw uniqueConflict(e, LABELS);
    }
    await this.audit.log({
      userId: actor.id, action: 'EMPLOYEE_CREATED', entity: 'Employee', ip,
      details: { id: created.id, employeeId, name: dto.name, role: created.user.role },
    });
    this.devices.syncEmployeeToDevices(created.userId); // new employees go to the device automatically
    return { employee: this.shape(created, actor), temporaryPassword: employeeId };
  }

  async update(id: number, dto: UpdateEmployeeDto, actor: AuthUser, ip?: string) {
    const before = await this.target(id, actor, INCLUDE);
    if (dto.role !== undefined && dto.role !== before.user.role) {
      if (before.userId === actor.id) throw new BadRequestException('You cannot change your own role');
      if (before.user.role === Role.ADMIN || before.user.role === Role.HR) {
        throw new BadRequestException(`${before.user.name} has ${before.user.role} access: change it on Users & Roles`);
      }
    }
    const dept = dto.departmentId === undefined ? before.departmentId : dto.departmentId;
    const desig = dto.designationId === undefined ? before.designationId : dto.designationId;
    await this.checkLinks(
      // an employee keeps a designation that was later unlinked or made inactive
      { departmentId: dept, designationId: desig, shiftId: dto.shiftId === undefined ? before.shiftId : dto.shiftId, reportsToId: dto.reportsToId, keepDesignationId: desig === before.designationId && dept === before.departmentId },
      id,
    );
    let after;
    try {
      after = await this.prisma.$transaction(async (tx) => {
        if (dto.name !== undefined || dto.role !== undefined) {
          await tx.user.update({ where: { id: before.userId }, data: { name: dto.name, role: dto.role } });
        }
        return tx.employee.update({
          where: { id },
          data: {
            departmentId: dto.departmentId,
            designationId: dto.designationId,
            shiftId: dto.shiftId,
            reportsToId: dto.reportsToId,
            gender: dto.gender,
            dateOfBirth: day(dto.dateOfBirth),
            bloodGroup: dto.bloodGroup,
            maritalStatus: dto.maritalStatus,
            nationalId: dto.nationalId,
            phone: dto.phone,
            personalEmail: dto.personalEmail,
            address: dto.address,
            emergencyContactName: dto.emergencyContactName,
            emergencyContactPhone: dto.emergencyContactPhone,
            hiredDate: day(dto.hiredDate) ?? undefined,
            deviceUserId: dto.deviceUserId,
            rfidCard: dto.rfidCard,
            policyExempt: dto.policyExempt,
            // turning the exemption off clears its date and reason
            policyExemptUntil: dto.policyExempt === false ? null : day(dto.policyExemptUntil),
            policyExemptReason: dto.policyExempt === false ? null : dto.policyExemptReason,
            employmentType: dto.employmentType,
            leaveCategory: dto.leaveCategory,
            trialEndDate: day(dto.trialEndDate),
            salary: dto.salary,
          },
          include: INCLUDE,
        });
      });
    } catch (e) {
      throw uniqueConflict(e, LABELS);
    }
    const flat = (e: EmployeeRow) => ({
      ...e,
      name: e.user.name,
      role: e.user.role,
      department: e.department?.name ?? null,
      designation: e.designation?.name ?? null,
      shift: e.shift?.name ?? null,
    });
    const changes = diff(flat(before), flat(after), [
      'name', 'role', 'department', 'designation', 'shift', 'reportsToId', 'gender', 'dateOfBirth', 'bloodGroup', 'maritalStatus',
      'nationalId', 'phone', 'personalEmail', 'address', 'emergencyContactName', 'emergencyContactPhone', 'hiredDate',
      'deviceUserId', 'rfidCard', 'policyExempt', 'policyExemptUntil', 'policyExemptReason', 'employmentType', 'leaveCategory', 'trialEndDate', 'salary',
    ]);
    await this.audit.log({ userId: actor.id, action: 'EMPLOYEE_UPDATED', entity: 'Employee', ip, details: { id, changes } as Prisma.InputJsonValue });
    if (after.status === 'ACTIVE' && (changes.name || changes.deviceUserId || changes.rfidCard)) {
      // a changed Device User ID keeps the same device slot, so enrolled fingerprints and face stay
      this.devices.syncEmployeeToDevices(after.userId, false, changes.deviceUserId ? before.deviceUserId : undefined);
    }
    return this.shape(after, actor);
  }

  async resign(id: number, dto: ResignDto, actor: AuthUser, ip?: string) {
    const e = await this.target(id, actor, { user: true });
    if (e.status === 'RESIGNED') throw new ConflictException('Employee has already resigned');
    if (e.userId === actor.id) throw new ForbiddenException('You cannot resign your own account');
    if (e.user.role === Role.ADMIN && e.user.isActive) await this.assertNotLastAdmin(e.userId);
    await this.prisma.$transaction([
      this.prisma.employee.update({ where: { id }, data: { status: 'RESIGNED', resignedDate: day(dto.resignedDate)!, resignReason: dto.reason } }),
      this.prisma.user.update({ where: { id: e.userId }, data: { isActive: false } }), // login stops working
    ]);
    await this.audit.log({ userId: actor.id, action: 'EMPLOYEE_RESIGNED', entity: 'Employee', ip, details: { id, employeeId: e.user.employeeId, resignedDate: dto.resignedDate, reason: dto.reason ?? null } });
    this.devices.syncEmployeeToDevices(e.userId, true);
    return { message: `${e.user.name} marked as resigned. Their login is disabled and they are removed from the devices.` };
  }

  async reactivate(id: number, actor: AuthUser, ip?: string) {
    const e = await this.target(id, actor, { user: true });
    if (e.status === 'ACTIVE') throw new ConflictException('Employee is already active');
    await this.prisma.$transaction([
      this.prisma.employee.update({ where: { id }, data: { status: 'ACTIVE', resignedDate: null, resignReason: null } }),
      this.prisma.user.update({ where: { id: e.userId }, data: { isActive: true } }),
    ]);
    await this.audit.log({ userId: actor.id, action: 'EMPLOYEE_REACTIVATED', entity: 'Employee', ip, details: { id, employeeId: e.user.employeeId } });
    this.devices.syncEmployeeToDevices(e.userId);
    return { message: `${e.user.name} is active again.` };
  }

  async resetPassword(id: number, actor: AuthUser, ip?: string) {
    const e = await this.target(id, actor, { user: true });
    if (e.userId === actor.id) throw new BadRequestException('Use Change password for your own account');
    const temp = temporaryPassword();
    await this.prisma.user.update({ where: { id: e.userId }, data: { passwordHash: await bcrypt.hash(temp, 10), mustChangePassword: true } });
    await this.audit.log({ userId: actor.id, action: 'PASSWORD_RESET', entity: 'User', ip, details: { userId: e.userId, employeeId: e.user.employeeId } });
    return { temporaryPassword: temp, message: `Temporary password set for ${e.user.name}. They must change it at their next sign-in.` };
  }
}
