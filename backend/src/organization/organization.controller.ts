import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { Request } from 'express';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { OrganizationService } from './organization.service';
import { CreateDepartmentDto, CreateDesignationDto, UpdateCompanyDto, UpdateDepartmentDto, UpdateDesignationDto } from './dto';

// Lists are needed by everyone who sees employee data (forms, filters).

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
  @Permission('company.edit')
  @Put('company')
  updateCompany(@Body() dto: UpdateCompanyDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.updateCompany(dto, this.actor(u, r));
  }

  @Permission('organization.view')
  @Get('departments')
  departments() {
    return this.org.departments();
  }

  @Permission('organization.manage')
  @Post('departments')
  createDepartment(@Body() dto: CreateDepartmentDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.createDepartment(dto, this.actor(u, r));
  }

  @Permission('organization.manage')
  @Patch('departments/:id')
  updateDepartment(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDepartmentDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.updateDepartment(id, dto, this.actor(u, r));
  }

  @Permission('organization.manage')
  @Delete('departments/:id')
  deleteDepartment(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.deleteDepartment(id, this.actor(u, r));
  }

  @Permission('organization.view')
  @Get('designations')
  designations() {
    return this.org.designations();
  }

  @Permission('organization.manage')
  @Post('designations')
  createDesignation(@Body() dto: CreateDesignationDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.createDesignation(dto, this.actor(u, r));
  }

  @Permission('organization.manage')
  @Patch('designations/:id')
  updateDesignation(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDesignationDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.updateDesignation(id, dto, this.actor(u, r));
  }

  @Permission('organization.manage')
  @Delete('designations/:id')
  deleteDesignation(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.org.deleteDesignation(id, this.actor(u, r));
  }
}
