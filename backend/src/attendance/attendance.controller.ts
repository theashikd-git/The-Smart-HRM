import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { IsISO8601 } from 'class-validator';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { AttendanceService } from './attendance.service';
import { CreateCorrectionDto, DecideCorrectionDto, ListAttendanceQuery, ListCorrectionsQuery, MonthlyQuery, RecalculateDto } from './dto';

const STAFF = [Role.ADMIN, Role.HR];
const REQUESTERS = [Role.ADMIN, Role.HR, Role.MANAGER, Role.SUPERVISOR];

class DateParam {
  @IsISO8601({ strict: true }, { message: 'Dates must be YYYY-MM-DD' }) date: string;
}

/** Everyone can read attendance; what they see is limited to the people they may see (employees: themselves). */
@Controller('attendance')
export class AttendanceController {
  constructor(private attendance: AttendanceService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: ListAttendanceQuery) {
    return this.attendance.list(u, q);
  }

  @Get('monthly')
  monthly(@CurrentUser() u: AuthUser, @Query() q: MonthlyQuery) {
    return this.attendance.monthly(u, q);
  }

  @Get('day/:employeeId')
  day(@CurrentUser() u: AuthUser, @Param('employeeId', ParseIntPipe) employeeId: number, @Query() q: DateParam) {
    return this.attendance.day(u, employeeId, q.date);
  }

  @Roles(...STAFF)
  @Post('recalculate')
  recalculate(@Body() dto: RecalculateDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.attendance.recalculate(dto, u, r.ip);
  }

  @Roles(...REQUESTERS)
  @Get('corrections')
  corrections(@CurrentUser() u: AuthUser, @Query() q: ListCorrectionsQuery) {
    return this.attendance.listCorrections(u, q.status);
  }

  @Roles(...REQUESTERS)
  @Post('corrections')
  correct(@Body() dto: CreateCorrectionDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.attendance.createCorrection(u, dto, r.ip);
  }

  @Roles(...STAFF)
  @Post('corrections/:id/approve')
  approve(@Param('id', ParseIntPipe) id: number, @Body() dto: DecideCorrectionDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.attendance.decide(u, id, true, dto.note, r.ip);
  }

  @Roles(...STAFF)
  @Post('corrections/:id/reject')
  reject(@Param('id', ParseIntPipe) id: number, @Body() dto: DecideCorrectionDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.attendance.decide(u, id, false, dto.note, r.ip);
  }
}
