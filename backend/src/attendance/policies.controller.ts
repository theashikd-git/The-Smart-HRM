import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { PoliciesService } from './policies.service';
import { CreatePolicyDto, UpdatePolicyDto } from './policies.dto';

const MANAGE = [Role.ADMIN, Role.HR];

/** HR/Admin manage attendance policies; the Director can read them. */
@Controller('attendance-policies')
export class PoliciesController {
  constructor(private policies: PoliciesService) {}

  @Roles(Role.ADMIN, Role.HR, Role.DIRECTOR)
  @Get()
  list() {
    return this.policies.list();
  }

  @Roles(...MANAGE)
  @Post()
  create(@Body() dto: CreatePolicyDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.create(dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...MANAGE)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePolicyDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.update(id, dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...MANAGE)
  @Post(':id/activate')
  activate(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.setActive(id, true, { userId: u.id, ip: r.ip });
  }

  @Roles(...MANAGE)
  @Post(':id/deactivate')
  deactivate(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.setActive(id, false, { userId: u.id, ip: r.ip });
  }

  @Roles(...MANAGE)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.remove(id, { userId: u.id, ip: r.ip });
  }
}
