import { ShiftType } from '@prisma/client';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Trim, TrimOrNull } from '../common/transforms';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const HHMM_MSG = 'Time must be HH:mm, e.g. 08:00';

export class CreateShiftDto {
  @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name: string;
  @IsOptional() @Trim() @IsString() @MaxLength(20) code?: string;
  @IsOptional() @IsEnum(ShiftType) type?: ShiftType;
  @IsOptional() @Trim() @Matches(HHMM, { message: HHMM_MSG }) startTime?: string;
  @IsOptional() @Trim() @Matches(HHMM, { message: HHMM_MSG }) endTime?: string;
  @IsOptional() @IsInt() @Min(30) @Max(24 * 60) requiredMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(240) graceMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(480) breakMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(480) overtimeAfterMinutes?: number;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(6) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) weeklyOffDays?: number[];
  @IsOptional() @IsInt() departmentId?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateShiftDto {
  @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(20) code?: string | null;
  @IsOptional() @IsEnum(ShiftType) type?: ShiftType;
  @IsOptional() @TrimOrNull() @Matches(HHMM, { message: HHMM_MSG }) startTime?: string | null;
  @IsOptional() @TrimOrNull() @Matches(HHMM, { message: HHMM_MSG }) endTime?: string | null;
  @IsOptional() @IsInt() @Min(30) @Max(24 * 60) requiredMinutes?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(240) graceMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(480) breakMinutes?: number;
  @IsOptional() @IsInt() @Min(0) @Max(480) overtimeAfterMinutes?: number;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(6) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) weeklyOffDays?: number[];
  @IsOptional() @IsInt() departmentId?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
