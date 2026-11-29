import { Module } from '@nestjs/common';
import { EmployeesModule } from '../employees/employees.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { LeaveModule } from '../leave/leave.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({ imports: [EmployeesModule, AttendanceModule, LeaveModule], controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
