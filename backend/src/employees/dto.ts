import { EmploymentType, Gender, LeaveCategory, MaritalStatus, Role } from '@prisma/client';
import {
  IsBoolean, IsDateString, IsEmail, IsEnum, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Trim, TrimOrNull } from '../common/transforms';
import { EMPLOYEE_ID_MESSAGE, EMPLOYEE_ID_PATTERN } from '../common/employee-id';

/** Roles that log in with an Employee ID. HR/Admin are staff accounts (System Users). */
export const EMPLOYEE_ROLES = [Role.EMPLOYEE, Role.SUPERVISOR, Role.MANAGER, Role.DIRECTOR] as const;
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const DEVICE_ID = /^\d{1,9}$/;
const CARD = /^\d{1,10}$/;

export class CreateEmployeeDto {
  @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name: string;
  /** Leave empty to get the next number automatically. */
  @IsOptional() @Trim() @Matches(EMPLOYEE_ID_PATTERN, { message: EMPLOYEE_ID_MESSAGE }) employeeId?: string;
  @IsOptional() @IsIn(EMPLOYEE_ROLES) role?: Role;

  @IsOptional() @IsInt() departmentId?: number;
  @IsOptional() @IsInt() designationId?: number;
  @IsOptional() @IsInt() shiftId?: number;
  @IsOptional() @IsInt() reportsToId?: number;

  @IsOptional() @IsEnum(Gender) gender?: Gender;
  @IsOptional() @IsDateString() dateOfBirth?: string;
  @IsOptional() @IsIn(BLOOD_GROUPS) bloodGroup?: string;
  @IsOptional() @IsEnum(MaritalStatus) maritalStatus?: MaritalStatus;
  @IsOptional() @Trim() @IsString() @MaxLength(30) nationalId?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @Trim() @IsEmail() @MaxLength(150) personalEmail?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) emergencyContactName?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(30) emergencyContactPhone?: string;
  @IsDateString({}, { message: 'hiredDate must be a date, e.g. 2026-11-28' }) hiredDate: string;

  @IsOptional() @Trim() @Matches(DEVICE_ID, { message: 'Device user ID must be numbers only (up to 9 digits)' }) deviceUserId?: string;
  @IsOptional() @Trim() @Matches(CARD, { message: 'RFID card must be numbers only' }) rfidCard?: string;

  @IsOptional() @IsBoolean() policyExempt?: boolean;
  @IsOptional() @IsDateString() policyExemptUntil?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) policyExemptReason?: string;
  @IsOptional() @IsEnum(EmploymentType) employmentType?: EmploymentType;
  @IsOptional() @IsEnum(LeaveCategory) leaveCategory?: LeaveCategory;
  @IsOptional() @IsDateString() trialEndDate?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999) salary?: number;
}

export class UpdateEmployeeDto {
  @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @IsOptional() @IsIn(EMPLOYEE_ROLES) role?: Role;

  @IsOptional() @IsInt() departmentId?: number | null;
  @IsOptional() @IsInt() designationId?: number | null;
  @IsOptional() @IsInt() shiftId?: number | null;
  @IsOptional() @IsInt() reportsToId?: number | null;

  @IsOptional() @IsEnum(Gender) gender?: Gender | null;
  @IsOptional() @IsDateString() dateOfBirth?: string | null;
  @IsOptional() @IsIn(BLOOD_GROUPS) bloodGroup?: string | null;
  @IsOptional() @IsEnum(MaritalStatus) maritalStatus?: MaritalStatus | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(30) nationalId?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(30) phone?: string | null;
  @IsOptional() @TrimOrNull() @IsEmail() @MaxLength(150) personalEmail?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(100) emergencyContactName?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(30) emergencyContactPhone?: string | null;
  @IsOptional() @IsDateString() hiredDate?: string;

  @IsOptional() @Trim() @Matches(DEVICE_ID, { message: 'Device user ID must be numbers only (up to 9 digits)' }) deviceUserId?: string;
  @IsOptional() @TrimOrNull() @Matches(CARD, { message: 'RFID card must be numbers only' }) rfidCard?: string | null;

  @IsOptional() @IsBoolean() policyExempt?: boolean;
  @IsOptional() @IsDateString() policyExemptUntil?: string | null;
  @IsOptional() @TrimOrNull() @IsString() @MaxLength(300) policyExemptReason?: string | null;
  @IsOptional() @IsEnum(EmploymentType) employmentType?: EmploymentType;
  @IsOptional() @IsEnum(LeaveCategory) leaveCategory?: LeaveCategory;
  @IsOptional() @IsDateString() trialEndDate?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999) salary?: number | null;
}

export class ResignDto {
  @IsDateString({}, { message: 'resignedDate must be a date, e.g. 2026-11-28' }) resignedDate: string;
  @IsOptional() @Trim() @IsString() @MaxLength(300) reason?: string;
}

export class ListEmployeesQuery {
  @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() departmentId?: number;
  @IsOptional() @IsIn(['ACTIVE', 'RESIGNED', 'ALL']) status?: 'ACTIVE' | 'RESIGNED' | 'ALL';
}
