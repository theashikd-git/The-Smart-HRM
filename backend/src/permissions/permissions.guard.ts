import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSION_KEY } from '../common/permissions';
import { PermissionsService } from './permissions.service';

/** Enforces @Permission('module.action') with the role's current permissions. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private reflector: Reflector, private permissions: PermissionsService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<string>(PERMISSION_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!key) return true;
    const user = ctx.switchToHttp().getRequest().user;
    if (!user || !(await this.permissions.has(user.role, key))) {
      throw new ForbiddenException('You do not have permission for this action');
    }
    return true;
  }
}
