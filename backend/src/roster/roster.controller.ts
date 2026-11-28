import { Body, Controller, Get, Post, Put, Query, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { RosterService } from './roster.service';
import { ApprovalsQuery, DecideRosterDto, RosterQuery, SaveRosterDto } from './dto';

@Controller('roster')
export class RosterController {
  constructor(private roster: RosterService) {}

  /** Everyone sees the roster they may see: HR/Admin/Director all, Manager/Supervisor their department, Employee their own. */
  @Get()
  view(@Query() q: RosterQuery, @CurrentUser() u: AuthUser) {
    return this.roster.view(u, q);
  }

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER, Role.SUPERVISOR)
  @Put()
  save(@Body() dto: SaveRosterDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.roster.save({ ...u, ip: r.ip }, dto);
  }

  @Roles(Role.ADMIN, Role.HR)
  @Get('approvals')
  approvals(@Query() q: ApprovalsQuery) {
    return this.roster.approvals(q);
  }

  @Roles(Role.ADMIN, Role.HR)
  @Get('approvals/count')
  count() {
    return this.roster.pendingCount();
  }

  @Roles(Role.ADMIN, Role.HR)
  @Post('approvals/decide')
  decide(@Body() dto: DecideRosterDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.roster.decide({ ...u, ip: r.ip }, dto);
  }
}
