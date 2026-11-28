import { Module } from '@nestjs/common';
import { HolidaysModule } from '../holidays/holidays.module';
import { EmployeesModule } from '../employees/employees.module';
import { LeaveController } from './leave.controller';
import { LeaveService } from './leave.service';
import { LeaveSetupService } from './leave-setup.service';

@Module({ imports: [HolidaysModule, EmployeesModule], controllers: [LeaveController], providers: [LeaveService, LeaveSetupService], exports: [LeaveService] })
export class LeaveModule {}
