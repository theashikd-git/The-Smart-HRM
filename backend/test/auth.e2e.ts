import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { AppModule } from '../src/app.module';

const PW = 'Password@123';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0);
  const base = `${await app.getUrl()}/api`;
  const call = async (path: string, body?: unknown, token?: string) => {
    const r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, json: await r.json().catch(() => ({})) as any };
  };

  let n = 0;
  const check = (name: string, cond: boolean) => { assert.ok(cond, name); console.log('ok -', name); n++; };

  check('health is public', (await call('/health')).status === 200);
  check('me requires token', (await call('/auth/me')).status === 401);

  const admin = await call('/auth/login/admin', { email: 'admin@hrm.local', password: PW });
  check('admin logs in with email', admin.status === 200 && admin.json.user.role === 'ADMIN');
  const hr = await call('/auth/login/admin', { email: 'HR@hrm.local', password: PW });
  check('hr logs in with email (case-insensitive)', hr.status === 200 && hr.json.user.role === 'HR');

  for (const [id, role] of [['001', 'DIRECTOR'], ['002', 'MANAGER'], ['003', 'SUPERVISOR'], ['004', 'EMPLOYEE']]) {
    const r = await call('/auth/login/employee', { employeeId: id, password: PW });
    check(`${role} logs in with employee id`, r.status === 200 && r.json.user.role === role);
  }

  check('wrong password rejected', (await call('/auth/login/admin', { email: 'admin@hrm.local', password: 'nope' })).status === 401);
  check('employee cannot use admin login', (await call('/auth/login/admin', { email: 'emp@hrm.local', password: PW })).status === 401);
  check('admin cannot use employee-id login (email rejected as Employee ID)', (await call('/auth/login/employee', { employeeId: 'admin@hrm.local', password: PW })).status === 400);
  check('bad payload rejected', (await call('/auth/login/employee', { employeeId: '001' })).status === 400);

  const me = await call('/auth/me', undefined, admin.json.accessToken);
  check('me returns user', me.status === 200 && me.json.email === 'admin@hrm.local');

  const emp = await call('/auth/login/employee', { employeeId: '004', password: PW });
  const t = emp.json.accessToken;
  check('change password: wrong current rejected', (await call('/auth/change-password', { currentPassword: 'x', newPassword: 'NewPass@123' }, t)).status === 400);
  check('change password: too short rejected', (await call('/auth/change-password', { currentPassword: PW, newPassword: 'short' }, t)).status === 400);
  check('change password works', (await call('/auth/change-password', { currentPassword: PW, newPassword: 'NewPass@123' }, t)).status === 200);
  check('old password no longer works', (await call('/auth/login/employee', { employeeId: '004', password: PW })).status === 401);
  check('new password works', (await call('/auth/login/employee', { employeeId: '004', password: 'NewPass@123' })).status === 200);
  // restore demo password
  const t2 = (await call('/auth/login/employee', { employeeId: '004', password: 'NewPass@123' })).json.accessToken;
  await call('/auth/change-password', { currentPassword: 'NewPass@123', newPassword: PW }, t2);

  const { PrismaClient } = await import('@prisma/client');
  const p = new PrismaClient();
  const actions = (await p.auditLog.findMany({ select: { action: true } })).map((a) => a.action);
  check('audit log has LOGIN, LOGIN_FAILED, PASSWORD_CHANGED', ['LOGIN', 'LOGIN_FAILED', 'PASSWORD_CHANGED'].every((a) => actions.includes(a)));
  await p.$disconnect();

  await app.close();
  console.log(`\n${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
