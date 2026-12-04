import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { IsISO8601 } from 'class-validator';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { AttendanceService } from './attendance.service';
import { CreateCorrectionDto, DecideCorrectionDto, ListAttendanceQuery, ListCorrectionsQuery, MonthlyQuery, RecalculateDto } from './dto';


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

  @Permission('attendance.recalculate')
  @Post('recalculate')
  recalculate(@Body() dto: RecalculateDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.attendance.recalculate(dto, u, r.ip);
  }

  @Permission('attendance.corrections')
  @Get('corrections')
  corrections(@CurrentUser() u: AuthUser, @Query() q: ListCorrectionsQuery) {
    return this.attendance.listCorrections(u, q.status);
  }

  @Permission('attendance.corrections')
  @Post('corrections')
  correct(@Body() dto: CreateCorrectionDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.attendance.createCorrection(u, dto, r.ip);
  }

  @Permission('attendance.approve')
  @Post('corrections/:id/approve')
  approve(@Param('id', ParseIntPipe) id: number, @Body() dto: DecideCorrectionDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.attendance.decide(u, id, true, dto.note, r.ip);
  }

  @Permission('attendance.approve')
  @Post('corrections/:id/reject')
  reject(@Param('id', ParseIntPipe) id: number, @Body() dto: DecideCorrectionDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.attendance.decide(u, id, false, dto.note, r.ip);
  }
}
