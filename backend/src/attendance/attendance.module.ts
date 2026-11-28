import { Module } from '@nestjs/common';
import { HolidaysModule } from '../holidays/holidays.module';
import { EmployeesModule } from '../employees/employees.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { PoliciesController } from './policies.controller';
import { PoliciesService } from './policies.service';

@Module({ imports: [HolidaysModule, EmployeesModule], controllers: [AttendanceController, PoliciesController], providers: [AttendanceService, PoliciesService], exports: [AttendanceService] })
export class AttendanceModule {}
