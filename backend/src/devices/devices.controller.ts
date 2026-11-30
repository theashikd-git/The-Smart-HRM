import { Body, Controller, DefaultValuePipe, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { DevicesService } from './devices.service';
import { CreateDeviceDto, ImportDeviceUsersDto, UpdateDeviceDto } from './dto';

const MANAGE = [Role.ADMIN, Role.HR];
const VIEW = [Role.ADMIN, Role.HR, Role.DIRECTOR]; // Director: read-only

@Controller('devices')
export class DevicesController {
  constructor(private devices: DevicesService) {}

  private actor(user: AuthUser, req: Request) {
    return { user, ip: req.ip };
  }

  @Roles(...VIEW)
  @Get('settings')
  settings() {
    return this.devices.settings();
  }

  @Roles(...MANAGE)
  @Get('enrollable-users')
  enrollableUsers() {
    return this.devices.enrollableUsers();
  }

  @Roles(...VIEW)
  @Get()
  list() {
    return this.devices.list();
  }

  @Roles(...VIEW)
  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.devices.get(id);
  }

  @Roles(...MANAGE)
  @Post()
  create(@Body() dto: CreateDeviceDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.create(dto, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDeviceDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.update(id, dto, this.actor(user, req));
  }

  /** Removal is Admin only. */
  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.remove(id, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/test')
  test(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.testConnection(id, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/sync')
  sync(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.syncPunches(id, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/sync-time')
  syncTime(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.syncTime(id, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/restart')
  restart(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.restart(id, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @Get(':id/users')
  deviceUsers(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.deviceUsers(id, this.actor(user, req));
  }

  /** Import people stored on the device who are not employees yet (optional body: { deviceUserIds }). */
  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/users/import')
  importUsers(@Param('id', ParseIntPipe) id: number, @Body() dto: ImportDeviceUsersDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.importUsers(id, this.actor(user, req), dto.deviceUserIds);
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/users/push-all')
  pushAll(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.pushAllUsers(id, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/users/:userId/push')
  pushUser(@Param('id', ParseIntPipe) id: number, @Param('userId', ParseIntPipe) userId: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.pushUser(id, userId, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @HttpCode(200)
  @Post(':id/users/:userId/clear-templates')
  clearTemplates(@Param('id', ParseIntPipe) id: number, @Param('userId', ParseIntPipe) userId: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.clearTemplates(id, userId, this.actor(user, req));
  }

  @Roles(...MANAGE)
  @Delete(':id/users/:userId')
  deleteUser(@Param('id', ParseIntPipe) id: number, @Param('userId', ParseIntPipe) userId: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.deleteUser(id, userId, this.actor(user, req));
  }

  @Roles(...VIEW)
  @Get(':id/logs')
  logs(@Param('id', ParseIntPipe) id: number, @Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number) {
    return this.devices.logs(id, take);
  }

  @Roles(...VIEW)
  @Get(':id/punches')
  punches(@Param('id', ParseIntPipe) id: number, @Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number) {
    return this.devices.punches(id, take);
  }
}
