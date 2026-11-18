import { IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class EmployeeLoginDto {
  @IsString() @IsNotEmpty() @MaxLength(50)
  employeeId: string;

  @IsString() @IsNotEmpty() @MaxLength(200)
  password: string;
}

export class AdminLoginDto {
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
