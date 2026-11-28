import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { ShiftsService } from './shifts.service';
import { CreateShiftDto, UpdateShiftDto } from './dto';

const MANAGE = [Role.ADMIN, Role.HR];
const VIEW = [Role.ADMIN, Role.HR, Role.DIRECTOR, Role.MANAGER, Role.SUPERVISOR];

@Controller('shifts')
export class ShiftsController {
  constructor(private shifts: ShiftsService) {}

  @Roles(...VIEW)
  @Get()
  list() {
    return this.shifts.list();
  }

  @Roles(...MANAGE)
  @Post()
  create(@Body() dto: CreateShiftDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.shifts.create(dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...MANAGE)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateShiftDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.shifts.update(id, dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...MANAGE)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.shifts.remove(id, { userId: u.id, ip: r.ip });
  }
}
