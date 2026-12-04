import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { Permission } from '../common/permissions';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { UsersService } from './users.service';
import { CreateUserDto, ListUsersQuery, UpdateUserDto } from './dto';

/** Login accounts. Administrator-only rules are checked in the service. */
@Controller('users')
export class UsersController {
  constructor(private users: UsersService) {}

  @Permission('users.view')
  @Get()
  list(@Query() q: ListUsersQuery) {
    return this.users.list(q);
  }

  @Permission('users.manage')
  @Post()
  create(@Body() dto: CreateUserDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.users.create(dto, u, r.ip);
  }

  @Permission('users.manage')
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUserDto, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.users.update(id, dto, u, r.ip);
  }

  @Permission('users.manage')
  @HttpCode(200)
  @Post(':id/reset-password')
  resetPassword(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() r: Request) {
    return this.users.resetPassword(id, u, r.ip);
  }
}
