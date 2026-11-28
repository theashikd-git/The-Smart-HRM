import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { EmployeesService } from './employees.service';
import { CreateEmployeeDto, ListEmployeesQuery, ResignDto, UpdateEmployeeDto } from './dto';

const MANAGE = [Role.ADMIN, Role.HR];
// Managers and Supervisors only see their own department (filtered in the service).
const VIEW = [Role.ADMIN, Role.HR, Role.DIRECTOR, Role.MANAGER, Role.SUPERVISOR];

@Controller('employees')
export class EmployeesController {
  constructor(private employees: EmployeesService) {}

  @Roles(...VIEW)
  @Get()
  list(@Query() q: ListEmployeesQuery, @CurrentUser() u: AuthUser) {
    return this.employees.list(q, u);
  }

  /** Own profile, for every role. */
  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.employees.me(u);
  }

  @Roles(...MANAGE)
  @Get('next-id')
  nextId() {
    return this.employees.nextId();
  }

  @Roles(...VIEW)
  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.employees.get(id, u);
  }

  @Roles(...MANAGE)
  @Post()
  create(@Body() dto: CreateEmployeeDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.create(dto, u, r.ip);
  }

  @Roles(...MANAGE)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateEmployeeDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.update(id, dto, u, r.ip);
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/resign')
  resign(@Param('id', ParseIntPipe) id: number, @Body() dto: ResignDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.resign(id, dto, u, r.ip);
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/reactivate')
  reactivate(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.reactivate(id, u, r.ip);
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/reset-password')
  resetPassword(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.resetPassword(id, u, r.ip);
  }
}
