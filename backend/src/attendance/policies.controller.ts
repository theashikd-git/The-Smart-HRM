import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { PoliciesService } from './policies.service';
import { CreatePolicyDto, UpdatePolicyDto } from './policies.dto';


/** HR/Admin manage attendance policies; the Director can read them. */
@Controller('attendance-policies')
export class PoliciesController {
  constructor(private policies: PoliciesService) {}

  @Permission('attendancePolicies.view')
  @Get()
  list() {
    return this.policies.list();
  }

  @Permission('attendancePolicies.manage')
  @Post()
  create(@Body() dto: CreatePolicyDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.create(dto, { userId: u.id, ip: r.ip });
  }

  @Permission('attendancePolicies.manage')
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePolicyDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.update(id, dto, { userId: u.id, ip: r.ip });
  }

  @Permission('attendancePolicies.manage')
  @Post(':id/activate')
  activate(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.setActive(id, true, { userId: u.id, ip: r.ip });
  }

  @Permission('attendancePolicies.manage')
  @Post(':id/deactivate')
  deactivate(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.setActive(id, false, { userId: u.id, ip: r.ip });
  }

  @Permission('attendancePolicies.manage')
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.policies.remove(id, { userId: u.id, ip: r.ip });
  }
}
