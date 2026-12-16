import { IsYmd } from '../common/ymd';
import { Type } from 'class-transformer';
import { AttendanceStatus, CorrectionStatus } from '@prisma/client';
import { IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { Trim, TrimOrNull } from '../common/transforms';

const DATE_MSG = 'Dates must be YYYY-MM-DD';
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const VIEWS = ['all', 'late', 'absent', 'overtime', 'missing', 'early'] as const;
export type View = (typeof VIEWS)[number];

export class ListAttendanceQuery {
  @IsYmd({ strict: true }, { message: DATE_MSG }) from: string;
  @IsYmd({ strict: true }, { message: DATE_MSG }) to: string;
  @IsOptional() @IsIn(VIEWS) view?: View;
  @IsOptional() @IsEnum(AttendanceStatus) status?: AttendanceStatus;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) departmentId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) employeeId?: number;
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string;
}

export class MonthlyQuery {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Month must be YYYY-MM' }) month: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) departmentId?: number;
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string;
}

export class RecalculateDto {
  @IsYmd({ strict: true }, { message: DATE_MSG }) from: string;
  @IsOptional() @IsYmd({ strict: true }, { message: DATE_MSG }) to?: string;
  @IsOptional() @IsInt() @Min(1) employeeId?: number;
}

export class CreateCorrectionDto {
  @IsInt() @Min(1) employeeId: number;
  @IsYmd({ strict: true }, { message: DATE_MSG }) date: string;
  @IsOptional() @TrimOrNull() @Matches(HHMM, { message: 'Check-in must be HH:mm' }) checkIn?: string | null;
  @IsOptional() @TrimOrNull() @Matches(HHMM, { message: 'Check-out must be HH:mm' }) checkOut?: string | null;
  @IsOptional() @IsEnum(AttendanceStatus) setStatus?: AttendanceStatus | null;
  @Trim() @IsString() @IsNotEmpty({ message: 'Give a reason for the correction' }) @MaxLength(300) reason: string;
}

export class ListCorrectionsQuery {
  @IsOptional() @IsEnum(CorrectionStatus) status?: CorrectionStatus;
}

export class DecideCorrectionDto {
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) note?: string | null;
}
