import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './common/roles.guard';
import { TemporaryPasswordGuard } from './common/temp-password.guard';
import { OrganizationModule } from './organization/organization.module';
import { ShiftsModule } from './shifts/shifts.module';
import { HolidaysModule } from './holidays/holidays.module';
import { AttendanceModule } from './attendance/attendance.module';
import { LeaveModule } from './leave/leave.module';
import { RosterModule } from './roster/roster.module';
import { EventsModule } from './events/app-events';
import { EmployeesModule } from './employees/employees.module';
import { HealthController } from './health.controller';
import { DevicesModule } from './devices/devices.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { ReportsModule } from './reports/reports.module';
import { UsersModule } from './users/users.module';
import { PermissionsModule } from './permissions/permissions.module';
import { PermissionsGuard } from './permissions/permissions.guard';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, AuditModule, PermissionsModule, EventsModule, AuthModule, DevicesModule, OrganizationModule, ShiftsModule, EmployeesModule, HolidaysModule, AttendanceModule, LeaveModule, RosterModule, DashboardModule, ReportsModule, UsersModule],
  controllers: [HealthController],
  providers: [
    // Global guards: every route needs a valid JWT unless marked @Public(),
    // and @Roles(...) is enforced on the backend.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: TemporaryPasswordGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    // @Permission(...): what each role may do, configurable on Roles & Permissions
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
