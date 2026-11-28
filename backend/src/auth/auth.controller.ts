import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { AdminLoginDto, ChangePasswordDto, EmployeeLoginDto } from './dto';
import { Public } from '../common/public.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { AllowTemporaryPassword } from '../common/temp-password.guard';

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public()
  @HttpCode(200)
  @Post('login/employee')
  loginEmployee(@Body() dto: EmployeeLoginDto, @Req() req: Request) {
    return this.auth.loginEmployee(dto.employeeId, dto.password, req.ip);
  }

  @Public()
  @HttpCode(200)
  @Post('login/admin')
  loginAdmin(@Body() dto: AdminLoginDto, @Req() req: Request) {
    return this.auth.loginAdmin(dto.email, dto.password, req.ip);
  }

  @AllowTemporaryPassword()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.publicUser(user);
  }

  @AllowTemporaryPassword()
  @HttpCode(200)
  @Post('change-password')
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto, @Req() req: Request) {
    return this.auth.changePassword(user.id, dto.currentPassword, dto.newPassword, req.ip);
  }
}
