import { Controller, Get } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { DashboardService } from './dashboard.service';

/** Read-only dashboard figures; each endpoint is limited to what the caller may see. */
@Controller('dashboard')
export class DashboardController {
  constructor(private dashboard: DashboardService) {}

  /** Today at a glance: hospital-wide for HR/Admin/Director, own department for Manager/Supervisor. */
  @Roles(Role.ADMIN, Role.HR, Role.DIRECTOR, Role.MANAGER, Role.SUPERVISOR)
  @Get('overview')
  overview(@CurrentUser() u: AuthUser) {
    return this.dashboard.overview(u);
  }

  /** Trends and breakdowns for hospital oversight. */
  @Roles(Role.ADMIN, Role.HR, Role.DIRECTOR)
  @Get('analytics')
  analytics(@CurrentUser() u: AuthUser) {
    return this.dashboard.analytics(u);
  }

  /** The caller's own day, month, leave balance and coming week. Every role. */
  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.dashboard.me(u);
  }
}
