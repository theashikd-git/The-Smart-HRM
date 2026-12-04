import { BadRequestException, Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/current-user.decorator';
import { PERMISSION_BY_KEY, PERMISSIONS } from '../common/permissions';

export interface PermissionChange {
  role: Role;
  permission: string;
  allowed: boolean;
}

/**
 * The permission matrix: built-in defaults plus the changes saved on the
 * Roles & Permissions screen. Administrators always hold every permission so
 * the system can never be locked out.
 */
@Injectable()
export class PermissionsService {
  private cache: Map<Role, Set<string>> | null = null;

  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async matrix(): Promise<Map<Role, Set<string>>> {
    if (this.cache) return this.cache;
    const m = new Map<Role, Set<string>>();
    for (const r of Object.values(Role)) m.set(r, new Set(PERMISSIONS.filter((p) => p.defaults.includes(r)).map((p) => p.key)));
    const rows = await this.prisma.rolePermission.findMany();
    for (const row of rows) {
      const def = PERMISSION_BY_KEY.get(row.permission);
      if (!def || row.role === Role.ADMIN || (def.adminOnly && row.allowed)) continue;
      if (row.allowed) m.get(row.role)!.add(row.permission);
      else m.get(row.role)!.delete(row.permission);
    }
    m.set(Role.ADMIN, new Set(PERMISSIONS.map((p) => p.key)));
    this.cache = m;
    return m;
  }

  async has(role: Role, key: string) {
    return (await this.matrix()).get(role)?.has(key) ?? false;
  }

  async forRole(role: Role) {
    return [...((await this.matrix()).get(role) ?? [])].sort();
  }

  /** Catalog + who has what, for the Roles & Permissions screen. */
  async overview() {
    const m = await this.matrix();
    return {
      roles: Object.values(Role),
      permissions: PERMISSIONS.map((p) => ({
        key: p.key, module: p.module, label: p.label, description: p.description ?? null,
        adminOnly: !!p.adminOnly, defaults: p.defaults,
      })),
      granted: Object.fromEntries([...m.entries()].map(([r, s]) => [r, [...s].sort()])),
    };
  }

  async update(changes: PermissionChange[], actor: AuthUser, ip?: string) {
    const before = await this.matrix();
    const applied: PermissionChange[] = [];
    for (const c of changes) {
      const def = PERMISSION_BY_KEY.get(c.permission);
      if (!def) throw new BadRequestException(`Unknown permission ${c.permission}`);
      if (c.role === Role.ADMIN) throw new BadRequestException('Administrators always have every permission');
      if (def.adminOnly && c.allowed) throw new BadRequestException(`"${def.label}" is for Administrators only`);
      if (before.get(c.role)!.has(c.permission) === c.allowed) continue;
      applied.push(c);
    }
    for (const c of applied) {
      const isDefault = PERMISSION_BY_KEY.get(c.permission)!.defaults.includes(c.role) === c.allowed;
      if (isDefault) {
        await this.prisma.rolePermission.deleteMany({ where: { role: c.role, permission: c.permission } });
      } else {
        await this.prisma.rolePermission.upsert({
          where: { role_permission: { role: c.role, permission: c.permission } },
          create: { role: c.role, permission: c.permission, allowed: c.allowed, updatedById: actor.id },
          update: { allowed: c.allowed, updatedById: actor.id },
        });
      }
    }
    this.cache = null;
    if (applied.length) {
      await this.audit.log({
        userId: actor.id, action: 'PERMISSIONS_CHANGED', entity: 'RolePermission', ip,
        details: { changes: applied.map((c) => ({ role: c.role, permission: c.permission, allowed: c.allowed })) },
      });
    }
    return { message: applied.length ? `${applied.length} permission(s) changed.` : 'Nothing changed.', ...(await this.overview()) };
  }

  async resetToDefaults(actor: AuthUser, ip?: string) {
    const r = await this.prisma.rolePermission.deleteMany({});
    this.cache = null;
    if (r.count) await this.audit.log({ userId: actor.id, action: 'PERMISSIONS_RESET', entity: 'RolePermission', ip, details: { removed: r.count } });
    return { message: 'All roles are back to the default permissions.', ...(await this.overview()) };
  }
}
