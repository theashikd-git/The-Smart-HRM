import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

const KEY = 'allowTemporaryPassword';
/** Routes a user may call before replacing a temporary password. */
export const AllowTemporaryPassword = () => SetMetadata(KEY, true);

/**
 * New Employee ID logins start with a temporary password and must set a new
 * one first. Until then every other route answers 403 (enforced here, not
 * only in the UI).
 */
@Injectable()
export class TemporaryPasswordGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const user = ctx.switchToHttp().getRequest().user;
    if (!user?.mustChangePassword) return true;
    if (this.reflector.getAllAndOverride<boolean>(KEY, [ctx.getHandler(), ctx.getClass()])) return true;
    throw new ForbiddenException('Please change your temporary password first');
  }
}
