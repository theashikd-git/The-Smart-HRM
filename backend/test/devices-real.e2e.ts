import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import * as net from 'net';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { FakeTerminal } from './zk-fake-terminal';
import { AppEvents } from '../src/events/app-events';

// Devices module in REAL mode (the default), talking to a simulated ZKTeco terminal on localhost.
delete process.env.DEVICE_MODE;
process.env.DEVICE_SCHEDULER = 'off';
process.env.DEVICE_TIMEOUT_MS = '2000';
const PW = 'Password@123';

async function main() {
  // the terminal already has staff enrolled by hand: "1" is employee 001, "77" is unknown
  const base0 = new Date();
  base0.setHours(9, 0, 0, 0);
  const at = (daysAgo: number, h: number) => new Date(base0.getTime() - daysAgo * 86400_000 + (h - 9) * 3600_000);
  const fake = new FakeTerminal({
    users: [
      { uid: 1, userId: '1', name: 'Enrolled On Device', privilege: 14, password: '9999' },
      { uid: 2, userId: '77', name: 'Visitor' },
    ],
    punches: [
      { userId: '1', time: at(1, 8) }, { userId: '1', time: at(1, 17) },
      { userId: '1', time: at(1, 17) }, // same punch twice in the log
      { userId: '77', time: at(1, 9) },
    ],
  });
  const port = await fake.start();

  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(0);
  const base = `${await app.getUrl()}/api`;
  const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
  };
  let n = 0;
  const check = (name: string, cond: boolean) => { assert.ok(cond, name); console.log('ok -', name); n++; };
  const hr = (await call('POST', '/auth/login/admin', undefined, { email: 'hr@hrm.local', password: PW })).json.accessToken as string;
  const p = new PrismaClient();
  const events: { userId: number | null; punchTime: Date }[][] = [];
  app.get(AppEvents).on('punches.added', (e) => { events.push(e.punches); });
  const emp001 = await p.user.findFirstOrThrow({ where: { employeeId: '001' } });

  check('real mode is the default', (await call('GET', '/devices/settings', hr)).json.mode === 'real');
  const dev = (await call('POST', '/devices', hr, { name: 'Real Gate', ipAddress: '127.0.0.1', port })).json;
  const test = await call('POST', `/devices/${dev.id}/test`, hr);
  check('test connection reads the terminal', test.json.success && /FAKE123456/.test(test.json.message) && /2 users/.test(test.json.message) && /4 punches/.test(test.json.message));
  const row = (await call('GET', `/devices/${dev.id}`, hr)).json;
  check('serial, model, firmware saved on the device', row.status === 'ONLINE' && row.serialNumber === 'FAKE123456' && row.deviceModel === 'uFace800 Plus' && /6\.60/.test(row.firmware));

  const s1 = await call('POST', `/devices/${dev.id}/sync`, hr);
  check('sync stores 3 distinct punches', s1.json.success && s1.json.records === 3);
  check('sync names the unmatched device user ID', s1.json.data.unknownIds.join() === '77' && /77/.test(s1.json.message));
  const s2 = await call('POST', `/devices/${dev.id}/sync`, hr);
  check('second sync adds nothing', s2.json.success && s2.json.records === 0);
  const rows = await p.devicePunch.findMany({ where: { deviceId: dev.id } });
  check('device user "1" is linked to employee 001', rows.filter((r) => r.deviceUserId === '1').every((r) => r.userId === emp001.id));
  check('real punches are marked source DEVICE', rows.every((r) => r.source === 'DEVICE'));

  // attendance is worked out in the background from the punches.added event
  check('attendance processing triggered once, for the new punches only', events.length === 1 && events[0].filter((x) => x.userId === emp001.id).length === 2);

  // enrolment: 001 keeps device slot 1, its admin rights and fingerprints
  const push = await call('POST', `/devices/${dev.id}/users/push-all`, hr);
  check('push all succeeds', push.json.success && /updated/.test(push.json.message));
  const slot1 = fake.users.get(1)!;
  check('employee 001 written into existing slot 1, admin rights kept', slot1.userId === '001' && slot1.privilege === 14 && slot1.password === '9999');
  check('visitor "77" left alone', fake.users.get(2)?.userId === '77');
  const onDev = await call('GET', `/devices/${dev.id}/users`, hr);
  check('device user list read', onDev.json.success && onDev.json.data.some((u: any) => u.userId === '004'));

  // a later punch by "77" links once an employee gets Device User ID 77
  const emp4 = await p.employee.findFirstOrThrow({ where: { user: { employeeId: '004' } } });
  await p.employee.update({ where: { id: emp4.id }, data: { deviceUserId: '77' } });
  const s3 = await call('POST', `/devices/${dev.id}/sync`, hr);
  check('earlier unmatched punches get linked', s3.json.success && s3.json.data.relinked === 1);
  await p.employee.update({ where: { id: emp4.id }, data: { deviceUserId: '004' } });

  // errors
  const closed = net.createServer();
  await new Promise<void>((r) => closed.listen(0, '127.0.0.1', () => r()));
  const closedPort = (closed.address() as net.AddressInfo).port;
  await new Promise<void>((r) => closed.close(() => r()));
  const wrong = (await call('POST', '/devices', hr, { name: 'Wrong port', ipAddress: '127.0.0.1', port: closedPort })).json;
  const wt = await call('POST', `/devices/${wrong.id}/test`, hr);
  check('wrong port: success=false with a port hint', wt.status === 200 && !wt.json.success && /4370/.test(wt.json.message));
  check('wrong port: device OFFLINE with the error saved', (await call('GET', `/devices/${wrong.id}`, hr)).json.lastError === wt.json.message);
  check('API still healthy', (await call('GET', '/health')).status === 200);

  // cleanup
  const ids = [dev.id, wrong.id];
  await p.devicePunch.deleteMany({ where: { deviceId: { in: ids } } });
  await p.deviceLog.deleteMany({ where: { deviceId: { in: ids } } });
  await p.device.deleteMany({ where: { id: { in: ids } } });
  await p.$disconnect();
  await app.close();
  await fake.stop();
  console.log(`\n${n} checks passed`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
