import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { HolidaysService } from './holidays.service';
import { CreateHolidayDto, ListHolidaysQuery, UpdateHolidayDto } from './dto';

const MANAGE = [Role.ADMIN, Role.HR];

@Controller('holidays')
export class HolidaysController {
  constructor(private holidays: HolidaysService) {}

  /** Every signed-in user can see holidays (calendars, dashboard). */
  @Get()
  list(@Query() q: ListHolidaysQuery) {
    return this.holidays.list(q.year);
  }

  @Roles(...MANAGE)
  @Post()
  create(@Body() dto: CreateHolidayDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.holidays.create(dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...MANAGE)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateHolidayDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.holidays.update(id, dto, { userId: u.id, ip: r.ip });
  }

  @Roles(...MANAGE)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.holidays.remove(id, { userId: u.id, ip: r.ip });
  }
}
