import { Body, Controller, Get, HttpCode, Post, Put, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Request } from 'express';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { Permission } from '../common/permissions';
import { PermissionsService } from './permissions.service';

class PermissionChangeDto {
  @IsIn(Object.values(Role)) role: Role;
  @IsString() @MaxLength(100) permission: string;
  @IsBoolean() allowed: boolean;
}

class UpdatePermissionsDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => PermissionChangeDto)
  changes: PermissionChangeDto[];
}

@Controller('permissions')
export class PermissionsController {
  constructor(private permissions: PermissionsService) {}

  /** The signed-in user's permissions (every role; used for the menu and buttons). */
  @Get('me')
  async me(@CurrentUser() u: AuthUser) {
    return { role: u.role, permissions: await this.permissions.forRole(u.role) };
  }

  @Permission('permissions.manage')
  @Get()
  overview() {
    return this.permissions.overview();
  }

  @Permission('permissions.manage')
  @Put()
  update(@Body() dto: UpdatePermissionsDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.permissions.update(dto.changes, u, r.ip);
  }

  @Permission('permissions.manage')
  @HttpCode(200)
  @Post('reset')
  reset(@CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.permissions.resetToDefaults(u, r.ip);
  }
}
