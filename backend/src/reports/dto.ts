import { IsYmd } from '../common/ymd';
import { Type } from 'class-transformer';
import { EmployeeStatus, LeaveStatus } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min, Max } from 'class-validator';
import { Trim } from '../common/transforms';

const DATE_MSG = 'Dates must be YYYY-MM-DD';

/** Shared filters: a date range plus optional department. */
export class RangeQuery {
  @IsYmd({ strict: true }, { message: DATE_MSG }) from: string;
  @IsYmd({ strict: true }, { message: DATE_MSG }) to: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) departmentId?: number;
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string;
}

export class LeaveReportQuery extends RangeQuery {
  @IsOptional() @IsEnum(LeaveStatus) status?: LeaveStatus;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) leaveTypeId?: number;
}

export class EmployeeReportQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) departmentId?: number;
  @IsOptional() @IsEnum(EmployeeStatus) status?: EmployeeStatus;
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) from?: string;
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) to?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string;
}

export class AuditQuery {
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) from?: string;
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) to?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) action?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(10) @Max(200) pageSize?: number;
}
