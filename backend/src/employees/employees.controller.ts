import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { EmployeesService } from './employees.service';
import { CreateEmployeeDto, ListEmployeesQuery, ResignDto, UpdateEmployeeDto } from './dto';

// Managers and Supervisors only see their own department (filtered in the service).

@Controller('employees')
export class EmployeesController {
  constructor(private employees: EmployeesService) {}

  @Permission('employees.view')
  @Get()
  list(@Query() q: ListEmployeesQuery, @CurrentUser() u: AuthUser) {
    return this.employees.list(q, u);
  }

  /** Own profile, for every role. */
  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.employees.me(u);
  }

  @Permission('employees.create')
  @Get('next-id')
  nextId() {
    return this.employees.nextId();
  }

  @Permission('employees.view')
  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    return this.employees.get(id, u);
  }

  @Permission('employees.create')
  @Post()
  create(@Body() dto: CreateEmployeeDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.create(dto, u, r.ip);
  }

  @Permission('employees.edit')
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateEmployeeDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.update(id, dto, u, r.ip);
  }

  @Permission('employees.resign')
  @HttpCode(200)
  @Post(':id/resign')
  resign(@Param('id', ParseIntPipe) id: number, @Body() dto: ResignDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.resign(id, dto, u, r.ip);
  }

  @Permission('employees.resign')
  @HttpCode(200)
  @Post(':id/reactivate')
  reactivate(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.reactivate(id, u, r.ip);
  }

  @Permission('employees.resetPassword')
  @HttpCode(200)
  @Post(':id/reset-password')
  resetPassword(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.employees.resetPassword(id, u, r.ip);
  }
}
