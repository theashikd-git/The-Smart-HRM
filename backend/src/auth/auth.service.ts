import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const ADMIN_ROLES: Role[] = [Role.ADMIN, Role.HR];
const INVALID = 'Invalid credentials';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private audit: AuditService,
  ) {}

  /** Everyone except HR/Admin logs in with their Employee ID. */
  async loginEmployee(employeeId: string, password: string, ip?: string) {
    const id = employeeId.trim();
    let user = await this.prisma.user.findUnique({ where: { employeeId: id } });
    // leading zeros do not matter: "18" (as typed on the terminal) finds "018"
    if (!user && /^\d+$/.test(id)) {
      const bare = id.replace(/^0+(?=\d)/, '');
      const padded = [...new Set([bare, ...Array.from({ length: 9 - bare.length }, (_, k) => bare.padStart(bare.length + k + 1, '0'))])];
      user = await this.prisma.user.findFirst({ where: { employeeId: { in: padded } } });
    }
    return this.finishLogin(user, password, 'employee', employeeId.trim(), ip, (u) =>
      !ADMIN_ROLES.includes(u.role),
    );
  }

  /** HR and Admin log in with email and password. */
  async loginAdmin(email: string, password: string, ip?: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalized } });
    return this.finishLogin(user, password, 'admin', normalized, ip, (u) =>
      ADMIN_ROLES.includes(u.role),
    );
  }

  private async finishLogin(
    user: User | null,
    password: string,
    channel: string,
    identifier: string,
    ip: string | undefined,
    allowed: (u: User) => boolean,
  ) {
    const ok =
      !!user && user.isActive && allowed(user) && (await bcrypt.compare(password, user.passwordHash));
    if (!ok || !user) {
      await this.audit.log({
        userId: user?.id,
        action: 'LOGIN_FAILED',
        entity: 'User',
        details: { channel, identifier },
        ip,
      });
      throw new UnauthorizedException(INVALID);
    }
    await this.audit.log({ userId: user.id, action: 'LOGIN', entity: 'User', details: { channel }, ip });
    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return { accessToken, user: this.publicUser(user) };
  }

  publicUser(u: Pick<User, 'id' | 'name' | 'role' | 'employeeId' | 'email' | 'mustChangePassword'>) {
    return { id: u.id, name: u.name, role: u.role, employeeId: u.employeeId, email: u.email, mustChangePassword: u.mustChangePassword };
  }

  async changePassword(userId: number, currentPassword: string, newPassword: string, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException('New password must be different from the current password');
    }
    if (user.employeeId && newPassword.trim() === user.employeeId) {
      throw new BadRequestException('New password must not be your Employee ID');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(newPassword, 10), mustChangePassword: false },
    });
    await this.audit.log({ userId, action: 'PASSWORD_CHANGED', entity: 'User', ip });
    return { message: 'Password changed' };
  }
}
