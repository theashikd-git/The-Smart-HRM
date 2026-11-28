import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEmail, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, Matches, Max, MaxLength, Min } from 'class-validator';
import { CleanName, Trim, TrimOrNull } from '../common/transforms';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class UpdateCompanyDto {
  @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(50) phone?: string | null;
  @IsOptional() @TrimOrNull() @IsEmail() @MaxLength(150) email?: string | null;
  @IsOptional() @TrimOrNull() @IsUrl({ require_protocol: false }) @MaxLength(200) website?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(20) code?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(60) timeZone?: string | null;
  @IsOptional() @TrimOrNull() @Matches(HHMM, { message: 'Office start must be HH:mm' }) officeStart?: string | null;
  @IsOptional() @TrimOrNull() @Matches(HHMM, { message: 'Office end must be HH:mm' }) officeEnd?: string | null;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) workingDays?: number[];
}

export class CreateDepartmentDto {
  @CleanName() @IsString() @IsNotEmpty() @MaxLength(100) name: string;
  @IsOptional() @Trim() @IsString() @MaxLength(20) code?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) designationIds?: number[];
  @IsOptional() @IsInt() managerId?: number | null;
}

export class UpdateDepartmentDto {
  @IsOptional() @CleanName() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(20) code?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) description?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) designationIds?: number[];
  @IsOptional() @IsInt() managerId?: number | null;
}

export class CreateDesignationDto {
  @CleanName() @IsString() @IsNotEmpty() @MaxLength(100) name: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) departmentIds?: number[];
}

export class UpdateDesignationDto {
  @IsOptional() @CleanName() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) description?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) departmentIds?: number[];
}
