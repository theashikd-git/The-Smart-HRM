import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';

// Devices module checks. Always uses the mock driver; never touches real hardware.
process.env.DEVICE_MODE = 'mock';
process.env.DEVICE_SCHEDULER = 'off';
const PW = 'Password@123';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0);
  const base = `${await app.getUrl()}/api`;
  const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const r = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
  };
  const login = async (kind: 'admin' | 'employee', id: string) =>
    (await call('POST', `/auth/login/${kind}`, undefined, kind === 'admin' ? { email: id, password: PW } : { employeeId: id, password: PW })).json.accessToken as string;

  let n = 0;
  const check = (name: string, cond: boolean) => { assert.ok(cond, name); console.log('ok -', name); n++; };

  const admin = await login('admin', 'admin@hrm.local');
  const hr = await login('admin', 'hr@hrm.local');
  const director = await login('employee', 'EMP001');
  const manager = await login('employee', 'EMP002');
  const employee = await login('employee', 'EMP004');

  // unique test addresses so the check can run again on the same database
  const octet = 10 + Math.floor(Math.random() * 200);
  const ip = `10.99.${octet}.${1 + Math.floor(Math.random() * 250)}`;

  check('devices need a token', (await call('GET', '/devices')).status === 401);
  check('employee cannot see devices', (await call('GET', '/devices', employee)).status === 403);
  check('manager cannot see devices', (await call('GET', '/devices', manager)).status === 403);
  check('settings report mock mode', (await call('GET', '/devices/settings', hr)).json.mode === 'mock');

  check('invalid IP rejected', (await call('POST', '/devices', hr, { name: 'Bad', ipAddress: '999.1.1.1' })).status === 400);
  const created = await call('POST', '/devices', hr, { name: 'Test Gate', ipAddress: ip, location: 'Main entrance' });
  check('HR adds a device (default port 4370)', created.status === 201 && created.json.port === 4370 && created.json.status === 'UNKNOWN');
  const id = created.json.id;
  check('duplicate IP and port rejected', (await call('POST', '/devices', hr, { name: 'Dup', ipAddress: ip })).status === 409);
  check('director cannot add a device', (await call('POST', '/devices', director, { name: 'X', ipAddress: '10.98.0.1' })).status === 403);
  check('director can view devices', (await call('GET', '/devices', director)).json.some((d: any) => d.id === id));

  check('HR edits a device', (await call('PATCH', `/devices/${id}`, hr, { name: 'Test Gate A' })).json.name === 'Test Gate A');

  const test = await call('POST', `/devices/${id}/test`, hr);
  check('test connection succeeds in mock mode', test.status === 200 && test.json.success === true);
  check('device is ONLINE after test', (await call('GET', `/devices/${id}`, hr)).json.status === 'ONLINE');

  const pushAll = await call('POST', `/devices/${id}/users/push-all`, hr);
  check('bulk sync sends employees with an Employee ID', pushAll.json.success && pushAll.json.records >= 4);
  const onDevice = await call('GET', `/devices/${id}/users`, hr);
  check('device user list contains EMP004', onDevice.json.data.some((u: any) => u.userId === 'EMP004'));

  const sync1 = await call('POST', `/devices/${id}/sync`, hr);
  check('sync from device pulls punches', sync1.json.success && sync1.json.records > 0);
  const sync2 = await call('POST', `/devices/${id}/sync`, hr);
  const punches = (await call('GET', `/devices/${id}/punches?take=500`, director)).json;
  check('re-sync never stores a punch twice', punches.length === sync1.json.records + sync2.json.records);
  check('punches are linked to employees', punches.every((p: any) => p.user && p.user.employeeId === p.deviceUserId));

  check('sync time works', (await call('POST', `/devices/${id}/sync-time`, hr)).json.success === true);
  check('restart works', (await call('POST', `/devices/${id}/restart`, hr)).json.success === true);

  const users = (await call('GET', '/devices/enrollable-users', hr)).json;
  const emp4 = users.find((u: any) => u.employeeId === 'EMP004');
  check('push one employee', (await call('POST', `/devices/${id}/users/${emp4.id}/push`, hr)).json.success === true);
  check('clear templates', (await call('POST', `/devices/${id}/users/${emp4.id}/clear-templates`, hr)).json.success === true);
  check('delete employee from device', (await call('DELETE', `/devices/${id}/users/${emp4.id}`, hr)).json.success === true);
  check('employee no longer on device', !(await call('GET', `/devices/${id}/users`, hr)).json.data.some((u: any) => u.userId === 'EMP004'));

  const logs = (await call('GET', `/devices/${id}/logs`, director)).json;
  check('sync history recorded', logs.some((l: any) => l.action === 'SYNC_PUNCHES' && l.success));

  // offline device: failure is reported, not thrown, and the API keeps working
  const off = await call('POST', '/devices', hr, { name: 'Offline', ipAddress: `192.0.2.${octet}` });
  const offTest = await call('POST', `/devices/${off.json.id}/test`, hr);
  check('unreachable device returns success=false (no 500)', offTest.status === 200 && offTest.json.success === false);
  check('unreachable device marked OFFLINE', (await call('GET', `/devices/${off.json.id}`, hr)).json.status === 'OFFLINE');
  check('API still healthy after device failure', (await call('GET', '/health')).status === 200);

  const p = new PrismaClient();
  const punchIds = (await p.devicePunch.findMany({ where: { deviceId: { in: [id, off.json.id] } }, select: { id: true } })).map((x) => x.id);
  const logIds = (await p.deviceLog.findMany({ where: { deviceId: { in: [id, off.json.id] } }, select: { id: true } })).map((x) => x.id);

  check('HR cannot remove a device (Admin only)', (await call('DELETE', `/devices/${id}`, hr)).status === 403);
  check('Admin removes a device', (await call('DELETE', `/devices/${id}`, admin)).status === 200);
  await call('DELETE', `/devices/${off.json.id}`, admin);
  check('removed device is gone', (await call('GET', `/devices/${id}`, admin)).status === 404);

  const actions = (await p.auditLog.findMany({ where: { action: { startsWith: 'DEVICE_' } }, select: { action: true } })).map((a) => a.action);
  check('audit log has DEVICE_CREATED, DEVICE_UPDATED, DEVICE_DELETED, DEVICE_SYNC_PUNCHES',
    ['DEVICE_CREATED', 'DEVICE_UPDATED', 'DEVICE_DELETED', 'DEVICE_SYNC_PUNCHES'].every((a) => actions.includes(a)));
  check('punches kept after device removal', (await p.devicePunch.count({ where: { id: { in: punchIds }, deviceId: null } })) === punchIds.length);
  // remove the test punches and device log rows so they never reach attendance
  await p.devicePunch.deleteMany({ where: { id: { in: punchIds } } });
  await p.deviceLog.deleteMany({ where: { id: { in: logIds } } });
  await p.$disconnect();

  await app.close();
  console.log(`\n${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
