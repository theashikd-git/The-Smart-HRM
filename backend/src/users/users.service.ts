import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/current-user.decorator';
import { temporaryPassword } from '../common/passwords';
import { uniqueConflict } from '../common/prisma-errors';
import { CreateUserDto, EMAIL_ROLES, ListUsersQuery, UpdateUserDto } from './dto';

const SELECT = {
  id: true, name: true, email: true, employeeId: true, role: true, isActive: true,
  mustChangePassword: true, createdAt: true,
  employee: { select: { id: true, status: true, department: { select: { name: true } } } },
} satisfies Prisma.UserSelect;

const isEmailRole = (r: Role) => (EMAIL_ROLES as readonly Role[]).includes(r);
const LABELS = { email: 'email', employeeId: 'Employee ID' };

/**
 * Login accounts for every role. HR/Admin accounts (email sign-in) are created
 * here; Employee ID roles (Employee, Supervisor, Manager, Director) are created
 * through Add employee, so they always have an employee profile.
 *
 * Rules (enforced here, not only in the UI):
 * - Only an Administrator creates or changes Administrator accounts.
 * - HR manages HR accounts and can link employees as HR.
 * - Nobody changes their own role or deactivates themselves, and the last
 *   active Administrator cannot be removed.
 * - Every new or reset account must set its own password at first sign-in.
 */
@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  list(q: ListUsersQuery) {
    const s = q.search?.trim();
    return this.prisma.user.findMany({
      where: {
        role: q.role,
        ...(s ? { OR: [{ name: { contains: s, mode: 'insensitive' } }, { email: { contains: s, mode: 'insensitive' } }, { employeeId: { contains: s } }] } : {}),
      },
      select: SELECT,
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
  }

  private assertCanGrant(actor: AuthUser, role: Role) {
    if (role === Role.ADMIN && actor.role !== Role.ADMIN) {
      throw new ForbiddenException('Only an Administrator can create or change Administrator accounts');
    }
  }

  async create(dto: CreateUserDto, actor: AuthUser, ip?: string) {
    this.assertCanGrant(actor, dto.role);
    const temp = temporaryPassword();
    const login = { passwordHash: await bcrypt.hash(temp, 10), mustChangePassword: true };
    let user;
    try {
      if (dto.employeeRecordId) {
        const e = await this.prisma.employee.findUnique({ where: { id: dto.employeeRecordId }, include: { user: true } });
        if (!e) throw new NotFoundException('Employee not found');
        if (e.status !== 'ACTIVE') throw new BadRequestException('Only active employees can be given HR or Admin access');
        if (isEmailRole(e.user.role)) throw new BadRequestException(`${e.user.name} already has ${e.user.role} access`);
        if (e.userId === actor.id) throw new BadRequestException('You cannot change your own role');
        user = await this.prisma.user.update({
          where: { id: e.userId },
          data: { role: dto.role, email: dto.email, ...login },
          select: SELECT,
        });
      } else {
        if (!dto.name) throw new BadRequestException('Name is required');
        user = await this.prisma.user.create({
          data: { name: dto.name, email: dto.email, role: dto.role, ...login },
          select: SELECT,
        });
      }
    } catch (e) {
      throw uniqueConflict(e, LABELS);
    }
    await this.audit.log({
      userId: actor.id, action: 'USER_CREATED', entity: 'User', ip,
      details: { id: user.id, email: user.email, role: user.role, linkedEmployee: user.employee?.id ?? null },
    });
    return { user, temporaryPassword: temp };
  }

  private async load(id: number, actor: AuthUser) {
    const u = await this.prisma.user.findUnique({ where: { id }, select: SELECT });
    if (!u) throw new NotFoundException('User not found');
    this.assertCanGrant(actor, u.role); // HR cannot touch Administrator accounts
    return u;
  }

  private async assertNotLastAdmin(id: number) {
    const others = await this.prisma.user.count({ where: { role: Role.ADMIN, isActive: true, id: { not: id } } });
    if (others === 0) throw new BadRequestException('At least one active Administrator must remain');
  }

  async update(id: number, dto: UpdateUserDto, actor: AuthUser, ip?: string) {
    const before = await this.load(id, actor);
    const roleChanged = dto.role !== undefined && dto.role !== before.role;
    if (roleChanged) {
      this.assertCanGrant(actor, dto.role!);
      if (id === actor.id) throw new BadRequestException('You cannot change your own role');
      // Accounts without an employee profile can only hold HR/Admin roles.
      if (!isEmailRole(dto.role!) && !before.employee) {
        throw new BadRequestException('Employee, Supervisor, Manager and Director accounts need an employee profile. Use Add employee instead.');
      }
      if (!isEmailRole(dto.role!) && !before.employeeId) {
        throw new BadRequestException('This account has no Employee ID to sign in with');
      }
      if (isEmailRole(dto.role!) && !(dto.email ?? before.email)) {
        throw new BadRequestException('HR and Administrator accounts need an email to sign in');
      }
    }
    // HR/Admin sign in with their email, so it cannot be removed from them
    const finalRole = dto.role ?? before.role;
    const finalEmail = dto.email === undefined ? before.email : dto.email;
    if (isEmailRole(finalRole) && !finalEmail) throw new BadRequestException('HR and Administrator accounts need an email to sign in');
    if (dto.isActive === false && id === actor.id) throw new BadRequestException('You cannot deactivate your own account');
    if (before.role === Role.ADMIN && before.isActive && ((roleChanged && dto.role !== Role.ADMIN) || dto.isActive === false)) {
      await this.assertNotLastAdmin(id);
    }
    // Employee profiles are deactivated through Resign, so attendance and devices stay in step.
    if (dto.isActive !== undefined && before.employee && dto.isActive !== before.isActive) {
      throw new BadRequestException('This person has an employee profile: use Resign or Reactivate on their employee page');
    }

    let after;
    try {
      after = await this.prisma.user.update({
        where: { id },
        data: { name: dto.name, email: dto.email, role: dto.role, isActive: dto.isActive },
        select: SELECT,
      });
    } catch (e) {
      throw uniqueConflict(e, LABELS);
    }
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of ['name', 'email', 'role', 'isActive'] as const) {
      if (dto[k] !== undefined && dto[k] !== before[k]) changes[k] = { from: before[k], to: dto[k] };
    }
    if (Object.keys(changes).length) {
      await this.audit.log({ userId: actor.id, action: 'USER_UPDATED', entity: 'User', ip, details: { id, changes } as Prisma.InputJsonValue });
    }
    return after;
  }

  async resetPassword(id: number, actor: AuthUser, ip?: string) {
    const u = await this.load(id, actor);
    if (id === actor.id) throw new BadRequestException('Use Change password for your own account');
    const temp = temporaryPassword();
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(temp, 10), mustChangePassword: true } });
    await this.audit.log({ userId: actor.id, action: 'PASSWORD_RESET', entity: 'User', ip, details: { userId: id, email: u.email, employeeId: u.employeeId } });
    return { temporaryPassword: temp, message: `Temporary password set for ${u.name}. They must change it at their next sign-in.` };
  }
}
