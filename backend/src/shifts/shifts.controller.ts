import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { ShiftsService } from './shifts.service';
import { CreateShiftDto, UpdateShiftDto } from './dto';


@Controller('shifts')
export class ShiftsController {
  constructor(private shifts: ShiftsService) {}

  @Permission('shifts.view')
  @Get()
  list() {
    return this.shifts.list();
  }

  @Permission('shifts.manage')
  @Post()
  create(@Body() dto: CreateShiftDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.shifts.create(dto, { userId: u.id, ip: r.ip });
  }

  @Permission('shifts.manage')
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateShiftDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.shifts.update(id, dto, { userId: u.id, ip: r.ip });
  }

  @Permission('shifts.manage')
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.shifts.remove(id, { userId: u.id, ip: r.ip });
  }
}
