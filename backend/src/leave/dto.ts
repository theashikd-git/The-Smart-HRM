import { IsYmd } from '../common/ymd';
import { Type } from 'class-transformer';
import { ApproverType, DayPart, LeaveCategory, LeaveKind, LeaveStatus } from '@prisma/client';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { CleanName, Trim, TrimOrNull } from '../common/transforms';

const DATE_MSG = 'Dates must be YYYY-MM-DD';

export class CreateLeaveRequestDto {
  /** Leave on behalf of someone else (HR/Admin; Manager/Supervisor for their own department). Leave out for yourself. */
  @IsOptional() @IsInt() @Min(1) employeeId?: number;
  @IsInt() @Min(1) leaveTypeId: number;
  @IsYmd({ strict: true }, { message: DATE_MSG }) startDate: string;
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) endDate?: string;
  @IsOptional() @IsEnum(DayPart) dayPart?: DayPart;
  @Trim() @IsString() @IsNotEmpty({ message: 'Give a reason' }) @MaxLength(500) reason: string;
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) overtimeDate?: string;
}

export const SCOPES = ['mine', 'team', 'approvals'] as const;
export class ListLeaveQuery {
  @IsOptional() @IsIn(SCOPES) scope?: (typeof SCOPES)[number];
  @IsOptional() @IsEnum(LeaveStatus) status?: LeaveStatus;
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) from?: string;
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) departmentId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) employeeId?: number;
}

export class BalanceQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) employeeId?: number;
}

export class NoteDto {
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(500) note?: string | null;
}

export class LeaveTypeDto {
  @CleanName() @IsString() @IsNotEmpty() @MaxLength(60) name: string;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(10) code?: string | null;
  @IsOptional() @IsEnum(LeaveKind) kind?: LeaveKind;
  @IsOptional() @IsBoolean() isPaid?: boolean;
  @IsOptional() @IsBoolean() requiresDocument?: boolean;
  @IsOptional() @IsBoolean() allowHalfDay?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateLeaveTypeDto {
  @IsOptional() @CleanName() @IsString() @IsNotEmpty() @MaxLength(60) name?: string;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(10) code?: string | null;
  @IsOptional() @IsBoolean() isPaid?: boolean;
  @IsOptional() @IsBoolean() requiresDocument?: boolean;
  @IsOptional() @IsBoolean() allowHalfDay?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class PolicyCellDto {
  @IsInt() leaveTypeId: number;
  @IsEnum(LeaveCategory) category: LeaveCategory;
  /** 0 or empty = this category does not get this leave type. */
  @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(365) daysPerYear: number;
  @IsOptional() @IsBoolean() carryForward?: boolean;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(365) maxCarryForward?: number;
}

export class SavePoliciesDto {
  @IsArray() @ArrayMaxSize(400) @ValidateNested({ each: true }) @Type(() => PolicyCellDto) cells: PolicyCellDto[];
}

export class TierDto {
  @IsEnum(ApproverType) type: ApproverType;
  @IsOptional() @IsInt() userId?: number | null;
}

export class SaveWorkflowDto {
  @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => TierDto) tiers: TierDto[];
}
