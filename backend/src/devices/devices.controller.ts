import { Body, Controller, DefaultValuePipe, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { DevicesService } from './devices.service';
import { CreateDeviceDto, ImportDeviceUsersDto, UpdateDeviceDto } from './dto';


@Controller('devices')
export class DevicesController {
  constructor(private devices: DevicesService) {}

  private actor(user: AuthUser, req: Request) {
    return { user, ip: req.ip };
  }

  @Permission('devices.view')
  @Get('settings')
  settings() {
    return this.devices.settings();
  }

  @Permission('devices.manage')
  @Get('enrollable-users')
  enrollableUsers() {
    return this.devices.enrollableUsers();
  }

  @Permission('devices.view')
  @Get()
  list() {
    return this.devices.list();
  }

  @Permission('devices.view')
  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.devices.get(id);
  }

  @Permission('devices.manage')
  @Post()
  create(@Body() dto: CreateDeviceDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.create(dto, this.actor(user, req));
  }

  @Permission('devices.manage')
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDeviceDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.update(id, dto, this.actor(user, req));
  }

  /** Removal is Admin only. */
  @Permission('devices.delete')
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.remove(id, this.actor(user, req));
  }

  @Permission('devices.manage')
  @HttpCode(200)
  @Post(':id/test')
  test(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.testConnection(id, this.actor(user, req));
  }

  @Permission('devices.manage')
  @HttpCode(200)
  @Post(':id/sync')
  sync(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.syncPunches(id, this.actor(user, req));
  }

  @Permission('devices.manage')
  @HttpCode(200)
  @Post(':id/sync-time')
  syncTime(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.syncTime(id, this.actor(user, req));
  }

  @Permission('devices.manage')
  @HttpCode(200)
  @Post(':id/restart')
  restart(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.restart(id, this.actor(user, req));
  }

  @Permission('devices.manage')
  @Get(':id/users')
  deviceUsers(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.deviceUsers(id, this.actor(user, req));
  }

  /** Import people stored on the device who are not employees yet (optional body: { deviceUserIds }). */
  @Permission('devices.manage')
  @HttpCode(200)
  @Post(':id/users/import')
  importUsers(@Param('id', ParseIntPipe) id: number, @Body() dto: ImportDeviceUsersDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.importUsers(id, this.actor(user, req), dto.deviceUserIds);
  }

  @Permission('devices.manage')
  @HttpCode(200)
  @Post(':id/users/push-all')
  pushAll(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.pushAllUsers(id, this.actor(user, req));
  }

  @Permission('devices.manage')
  @HttpCode(200)
  @Post(':id/users/:userId/push')
  pushUser(@Param('id', ParseIntPipe) id: number, @Param('userId', ParseIntPipe) userId: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.pushUser(id, userId, this.actor(user, req));
  }

  @Permission('devices.manage')
  @HttpCode(200)
  @Post(':id/users/:userId/clear-templates')
  clearTemplates(@Param('id', ParseIntPipe) id: number, @Param('userId', ParseIntPipe) userId: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.clearTemplates(id, userId, this.actor(user, req));
  }

  @Permission('devices.manage')
  @Delete(':id/users/:userId')
  deleteUser(@Param('id', ParseIntPipe) id: number, @Param('userId', ParseIntPipe) userId: number, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.devices.deleteUser(id, userId, this.actor(user, req));
  }

  @Permission('devices.view')
  @Get(':id/logs')
  logs(@Param('id', ParseIntPipe) id: number, @Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number) {
    return this.devices.logs(id, take);
  }

  @Permission('devices.view')
  @Get(':id/punches')
  punches(@Param('id', ParseIntPipe) id: number, @Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number) {
    return this.devices.punches(id, take);
  }
}
