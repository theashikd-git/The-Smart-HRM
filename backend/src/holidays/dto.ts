import { Type } from 'class-transformer';
import { HolidayType } from '@prisma/client';
import { IsEnum, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CleanName, TrimOrNull } from '../common/transforms';

const DATE_MSG = 'Dates must be YYYY-MM-DD';

export class CreateHolidayDto {
  @CleanName() @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @IsOptional() @IsEnum(HolidayType) type?: HolidayType;
  @IsISO8601({ strict: true }, { message: DATE_MSG }) startDate: string;
  /** Last day of the holiday; leave empty for a one-day holiday. */
  @IsOptional() @IsISO8601({ strict: true }, { message: DATE_MSG }) endDate?: string;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) description?: string | null;
}

export class UpdateHolidayDto {
  @IsOptional() @CleanName() @IsString() @IsNotEmpty() @MaxLength(120) name?: string;
  @IsOptional() @IsEnum(HolidayType) type?: HolidayType;
  @IsOptional() @IsISO8601({ strict: true }, { message: DATE_MSG }) startDate?: string;
  @IsOptional() @IsISO8601({ strict: true }, { message: DATE_MSG }) endDate?: string;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) description?: string | null;
}

export class ListHolidaysQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year?: number;
}
