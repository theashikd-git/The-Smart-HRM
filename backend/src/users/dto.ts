import { Role } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { CleanName } from '../common/transforms';

/** Roles that sign in with email and password (no Employee ID login). */
export const EMAIL_ROLES = [Role.HR, Role.ADMIN] as const;
/** Roles that sign in with an Employee ID; they are created through Add employee. */
export const EMPLOYEE_ID_ROLES = [Role.EMPLOYEE, Role.SUPERVISOR, Role.MANAGER, Role.DIRECTOR] as const;

const lower = () => Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() || null : value));

/**
 * Create an HR or Administrator login. Either a new standalone account (name +
 * email), or give an existing employee HR/Admin access by passing employeeRecordId:
 * they keep their employee profile and sign in with the email from then on.
 */
export class CreateUserDto {
  @IsIn(EMAIL_ROLES) role: Role;
  @lower() @IsEmail() @MaxLength(200) email: string;
  @IsOptional() @CleanName() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  /** Employee.id of an existing employee to link (optional). */
  @IsOptional() @IsInt() employeeRecordId?: number;
}

export class UpdateUserDto {
  @IsOptional() @CleanName() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  /** null or "" removes the email (only for Employee ID logins). */
  @IsOptional() @lower() @IsEmail() @MaxLength(200) email?: string | null;
  @IsOptional() @IsIn(Object.values(Role)) role?: Role;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListUsersQuery {
  @IsOptional() @IsIn(Object.values(Role)) role?: Role;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}
