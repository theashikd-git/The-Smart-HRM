import { Body, Controller, Get, Post, Put, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { Permission } from '../common/permissions';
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

  @Permission('roster.edit')
  @Put()
  save(@Body() dto: SaveRosterDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.roster.save({ ...u, ip: r.ip }, dto);
  }

  @Permission('roster.approve')
  @Get('approvals')
  approvals(@CurrentUser() u: AuthUser, @Query() q: ApprovalsQuery) {
    return this.roster.approvals(u, q);
  }

  @Permission('roster.approve')
  @Get('approvals/count')
  count(@CurrentUser() u: AuthUser) {
    return this.roster.pendingCount(u);
  }

  @Permission('roster.approve')
  @Post('approvals/decide')
  decide(@Body() dto: DecideRosterDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.roster.decide({ ...u, ip: r.ip }, dto);
  }
}
