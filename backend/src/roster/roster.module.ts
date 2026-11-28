import { Module } from '@nestjs/common';
import { EmployeesModule } from '../employees/employees.module';
import { HolidaysModule } from '../holidays/holidays.module';
import { RosterController } from './roster.controller';
import { RosterService } from './roster.service';

@Module({ imports: [EmployeesModule, HolidaysModule], controllers: [RosterController], providers: [RosterService] })
export class RosterModule {}
