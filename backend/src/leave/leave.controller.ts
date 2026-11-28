import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { IsISO8601, IsOptional } from 'class-validator';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { LeaveService } from './leave.service';
import { LeaveSetupService } from './leave-setup.service';
import { BalanceQuery, CreateLeaveRequestDto, LeaveTypeDto, ListLeaveQuery, NoteDto, SavePoliciesDto, SaveWorkflowDto, UpdateLeaveTypeDto } from './dto';

const STAFF = [Role.ADMIN, Role.HR];
const VIEW_SETUP = [Role.ADMIN, Role.HR, Role.DIRECTOR];

class DayQuery {
  @IsOptional() @IsISO8601({ strict: true }) date?: string;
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

  @Roles(Role.ADMIN, Role.HR, Role.MANAGER)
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

  @Roles(...STAFF)
  @Post('types')
  createType(@CurrentUser() u: AuthUser, @Body() dto: LeaveTypeDto, @Req() r: Request) {
    return this.setup.createType(dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...STAFF)
  @Patch('types/:id')
  updateType(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateLeaveTypeDto, @Req() r: Request) {
    return this.setup.updateType(id, dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...VIEW_SETUP)
  @Get('policies')
  policies() {
    return this.setup.policies();
  }

  @Roles(...STAFF)
  @Put('policies')
  savePolicies(@CurrentUser() u: AuthUser, @Body() dto: SavePoliciesDto, @Req() r: Request) {
    return this.setup.savePolicies(dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...VIEW_SETUP)
  @Get('workflows')
  workflows() {
    return this.setup.workflows();
  }

  @Roles(...STAFF)
  @Put('workflows/:departmentId')
  saveWorkflow(@CurrentUser() u: AuthUser, @Param('departmentId', ParseIntPipe) id: number, @Body() dto: SaveWorkflowDto, @Req() r: Request) {
    return this.setup.saveWorkflow(id, dto, { userId: u.id, ip: r.ip });
  }
}
