import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { OrganizationService } from './organization.service';
import { CreateDepartmentDto, CreateDesignationDto, UpdateCompanyDto, UpdateDepartmentDto, UpdateDesignationDto } from './dto';

const MANAGE = [Role.ADMIN, Role.HR];
// Lists are needed by everyone who sees employee data (forms, filters).
const VIEW = [Role.ADMIN, Role.HR, Role.DIRECTOR, Role.MANAGER, Role.SUPERVISOR];

@Controller()
export class OrganizationController {
  constructor(private org: OrganizationService) {}

  private actor(user: AuthUser, req: Request) {
    return { userId: user.id, ip: req.ip };
  }

  @Get('company')
  company() {
    return this.org.company();
  }

  /** Company profile is a System Setting: Admin only. */
  @Roles(Role.ADMIN)
  @Put('company')
  updateCompany(@Body() dto: UpdateCompanyDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.updateCompany(dto, this.actor(u, r));
  }

  @Roles(...VIEW)
  @Get('departments')
  departments() {
    return this.org.departments();
  }

  @Roles(...MANAGE)
  @Post('departments')
  createDepartment(@Body() dto: CreateDepartmentDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.createDepartment(dto, this.actor(u, r));
  }

  @Roles(...MANAGE)
  @Patch('departments/:id')
  updateDepartment(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDepartmentDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.updateDepartment(id, dto, this.actor(u, r));
  }

  @Roles(...MANAGE)
  @Delete('departments/:id')
  deleteDepartment(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.deleteDepartment(id, this.actor(u, r));
  }

  @Roles(...VIEW)
  @Get('designations')
  designations() {
    return this.org.designations();
  }

  @Roles(...MANAGE)
  @Post('designations')
  createDesignation(@Body() dto: CreateDesignationDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.createDesignation(dto, this.actor(u, r));
  }

  @Roles(...MANAGE)
  @Patch('designations/:id')
  updateDesignation(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDesignationDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.updateDesignation(id, dto, this.actor(u, r));
  }

  @Roles(...MANAGE)
  @Delete('designations/:id')
  deleteDesignation(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.deleteDesignation(id, this.actor(u, r));
  }
}
