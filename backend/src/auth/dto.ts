import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { EMPLOYEE_ID_MESSAGE, EMPLOYEE_ID_PATTERN } from '../common/employee-id';

export class EmployeeLoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Matches(EMPLOYEE_ID_PATTERN, { message: EMPLOYEE_ID_MESSAGE })
  employeeId: string;

  @IsString() @IsNotEmpty() @MaxLength(200)
  password: string;
}

export class AdminLoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail() @MaxLength(200)
  email: string;

  @IsString() @IsNotEmpty() @MaxLength(200)
  password: string;
}

export class ChangePasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  currentPassword: string;

  @IsString() @MinLength(8) @MaxLength(200)
  newPassword: string;
}
