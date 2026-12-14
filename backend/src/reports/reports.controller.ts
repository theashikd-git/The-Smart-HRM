import { Controller, Get, Query } from '@nestjs/common';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { ReportsService } from './reports.service';
import { AuditQuery, EmployeeReportQuery, LeaveReportQuery, RangeQuery } from './dto';

/** Read-only reports. Each one is limited to the employees the caller may see. */
@Controller()
export class ReportsController {
  constructor(private reports: ReportsService) {}

  @Permission('reports.view')
  @Get('reports/attendance')
  attendance(@CurrentUser() u: AuthUser, @Query() q: RangeQuery) {
    return this.reports.attendance(u, q);
  }

  @Permission('reports.view')
  @Get('reports/leave')
  leave(@CurrentUser() u: AuthUser, @Query() q: LeaveReportQuery) {
    return this.reports.leave(u, q);
  }

  @Permission('reports.view')
  @Get('reports/employees')
  employees(@CurrentUser() u: AuthUser, @Query() q: EmployeeReportQuery) {
    return this.reports.employees(u, q);
  }

  /** System-wide activity log. */
  @Permission('audit.view')
  @Get('audit')
  audit(@Query() q: AuditQuery) {
    return this.reports.audit(q);
  }

  @Permission('audit.view')
  @Get('audit/actions')
  auditActions() {
    return this.reports.auditActions();
  }
}
