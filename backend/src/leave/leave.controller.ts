import { IsYmd } from '../common/ymd';
import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { IsOptional } from 'class-validator';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { LeaveService } from './leave.service';
import { LeaveSetupService } from './leave-setup.service';
import { BalanceQuery, CreateLeaveRequestDto, LeaveTypeDto, ListLeaveQuery, NoteDto, SavePoliciesDto, SaveWorkflowDto, UpdateLeaveTypeDto } from './dto';


class DayQuery {
  @IsOptional() @IsYmd({ strict: true }) date?: string;
}

@Controller('leave')
export class LeaveController {
  constructor(private leave: LeaveService, private setup: LeaveSetupService) {}

  // requests: every role; what each sees is limited in the service
  @Get('requests')
  list(@CurrentUser() u: AuthUser, @Query() q: ListLeaveQuery) {
    return this.leave.list(u, q);
  }

  @Post('requests')
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateLeaveRequestDto, @Req() r: Request) {
    return this.leave.create(u, dto, r.ip);
  }

  @Post('requests/:id/approve')
  approve(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: NoteDto, @Req() r: Request) {
    return this.leave.approve(u, id, dto.note, r.ip);
  }

  @Post('requests/:id/reject')
  reject(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: NoteDto, @Req() r: Request) {
    return this.leave.reject(u, id, dto.note, r.ip);
  }

  @Post('requests/:id/request-cancel')
  requestCancel(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: NoteDto, @Req() r: Request) {
    return this.leave.requestCancel(u, id, dto.note, r.ip);
  }

  @Permission('leave.cancel')
  @Post('requests/:id/cancel')
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: NoteDto, @Req() r: Request) {
    return this.leave.cancel(u, id, dto.note, r.ip);
  }

  @Get('balances')
  balances(@CurrentUser() u: AuthUser, @Query() q: BalanceQuery) {
    return this.leave.balances(u, q.employeeId);
  }

  @Get('on-leave')
  onLeave(@CurrentUser() u: AuthUser, @Query() q: DayQuery) {
    return this.leave.onLeave(u, q.date);
  }

  // setup
  @Get('types')
  types() {
    return this.setup.types();
  }

  @Permission('leave.setup.manage')
  @Post('types')
  createType(@CurrentUser() u: AuthUser, @Body() dto: LeaveTypeDto, @Req() r: Request) {
    return this.setup.createType(dto, { userId: u.id, ip: r.ip });
  }

  @Permission('leave.setup.manage')
  @Patch('types/:id')
  updateType(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateLeaveTypeDto, @Req() r: Request) {
    return this.setup.updateType(id, dto, { userId: u.id, ip: r.ip });
  }

  @Permission('leave.setup.view')
  @Get('policies')
  policies() {
    return this.setup.policies();
  }

  @Permission('leave.setup.manage')
  @Put('policies')
  savePolicies(@CurrentUser() u: AuthUser, @Body() dto: SavePoliciesDto, @Req() r: Request) {
    return this.setup.savePolicies(dto, { userId: u.id, ip: r.ip });
  }

  @Permission('leave.setup.view')
  @Get('workflows')
  workflows() {
    return this.setup.workflows();
  }

  @Permission('leave.setup.manage')
  @Put('workflows/:departmentId')
  saveWorkflow(@CurrentUser() u: AuthUser, @Param('departmentId', ParseIntPipe) id: number, @Body() dto: SaveWorkflowDto, @Req() r: Request) {
    return this.setup.saveWorkflow(id, dto, { userId: u.id, ip: r.ip });
  }
}
