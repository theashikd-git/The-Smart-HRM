import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { HolidaysService } from '../src/holidays/holidays.service';

// Government holiday checks. Uses the year 2099 and cleans up everything it creates.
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
  const loginEmp = async (id: string, pw = PW) => call('POST', '/auth/login/employee', undefined, { employeeId: id, password: pw });
  const tok = async (kind: 'admin' | 'employee', id: string) =>
    (kind === 'admin' ? await call('POST', '/auth/login/admin', undefined, { email: id, password: PW }) : await loginEmp(id)).json.accessToken as string;

  let n = 0;
  const check = (name: string, cond: boolean) => { assert.ok(cond, name); console.log('ok -', name); n++; };
  const p = new PrismaClient();
  const ids: number[] = [];

  try {
    const hr = await tok('admin', 'hr@hrm.local');
    const admin = await tok('admin', 'admin@hrm.local');
    const director = await tok('employee', '001');
    const manager = await tok('employee', '002');
    const employee = await tok('employee', '004');
    await p.holiday.deleteMany({ where: { startDate: { gte: new Date('2099-01-01') } } });

    check('sign-in required', (await call('GET', '/holidays')).status === 401);
    const one = await call('POST', '/holidays', hr, { name: 'Victory  Day', startDate: '2099-12-16' });
    ids.push(one.json.id);
    check('HR adds a one-day holiday', one.status === 201 && one.json.endDate === '2099-12-16' && one.json.days === 1 && one.json.type === 'GOVERNMENT');
    check('name is tidied', one.json.name === 'Victory Day');
    const eid = await call('POST', '/holidays', admin, { name: 'Eid ul-Fitr', type: 'GOVERNMENT', startDate: '2099-03-28', endDate: '2099-04-01', description: 'Five days' });
    ids.push(eid.json.id);
    check('Admin adds a multi-day holiday across a month end', eid.status === 201 && eid.json.days === 5);
    const co = await call('POST', '/holidays', hr, { name: 'Hospital Day', type: 'COMPANY', startDate: '2099-07-01' });
    ids.push(co.json.id);
    check('company holiday type', co.status === 201 && co.json.type === 'COMPANY');

    check('overlapping dates rejected', (await call('POST', '/holidays', hr, { name: 'X', startDate: '2099-04-01' })).status === 409);
    check('end before start rejected', (await call('POST', '/holidays', hr, { name: 'X', startDate: '2099-05-10', endDate: '2099-05-09' })).status === 400);
    check('longer than 31 days rejected', (await call('POST', '/holidays', hr, { name: 'X', startDate: '2099-08-01', endDate: '2099-09-15' })).status === 400);
    check('impossible date rejected', (await call('POST', '/holidays', hr, { name: 'X', startDate: '2099-02-30' })).status === 400);
    check('empty name rejected', (await call('POST', '/holidays', hr, { name: '  ', startDate: '2099-05-01' })).status === 400);
    check('Director cannot add holidays', (await call('POST', '/holidays', director, { name: 'X', startDate: '2099-05-01' })).status === 403);
    check('Manager cannot add holidays', (await call('POST', '/holidays', manager, { name: 'X', startDate: '2099-05-01' })).status === 403);
    check('Employee cannot delete holidays', (await call('DELETE', `/holidays/${one.json.id}`, employee)).status === 403);

    const list = await call('GET', '/holidays?year=2099', employee);
    check('everyone can list holidays for a year, in date order', list.status === 200 && list.json.map((h: any) => h.id).join() === [eid.json.id, co.json.id, one.json.id].join());
    check('other years are not listed', (await call('GET', '/holidays?year=2098', hr)).json.every((h: any) => !ids.includes(h.id)));
    check('bad year rejected', (await call('GET', '/holidays?year=abc', hr)).status === 400);

    const dates = await app.get(HolidaysService).datesBetween('2099-03-30', '2099-07-01');
    check('holiday dates for attendance cover each day in range', dates.size === 4 && dates.get('2099-04-01') === 'Eid ul-Fitr' && dates.has('2099-07-01') && !dates.has('2099-03-29'));
    const moved = await call('PATCH', `/holidays/${one.json.id}`, hr, { startDate: '2099-12-17' });
    check('moving a one-day holiday moves its end too', moved.status === 200 && moved.json.startDate === '2099-12-17' && moved.json.endDate === '2099-12-17');
    const longer = await call('PATCH', `/holidays/${eid.json.id}`, hr, { endDate: '2099-04-02', description: null });
    check('extend a holiday and clear its description', longer.status === 200 && longer.json.days === 6 && longer.json.description === null);
    check('editing into another holiday rejected', (await call('PATCH', `/holidays/${co.json.id}`, hr, { startDate: '2099-03-30' })).status === 409);
    check('editing a missing holiday is 404', (await call('PATCH', '/holidays/99999999', hr, { name: 'X' })).status === 404);

    check('deleting works', (await call('DELETE', `/holidays/${co.json.id}`, hr)).status === 200);
    check('deleted holiday is gone', (await call('GET', '/holidays?year=2099', hr)).json.length === 2);

    const actions = (await p.auditLog.findMany({ where: { entity: 'Holiday', createdAt: { gte: new Date(Date.now() - 600_000) } }, select: { action: true, details: true } }));
    check('audit log has holiday created, updated (with old and new dates) and deleted',
      ['HOLIDAY_CREATED', 'HOLIDAY_UPDATED', 'HOLIDAY_DELETED'].every((a) => actions.some((x) => x.action === a)) &&
      actions.some((x) => x.action === 'HOLIDAY_UPDATED' && (x.details as any)?.changes?.startDate?.from === '2099-12-16'));
  } finally {
    await p.holiday.deleteMany({ where: { id: { in: ids } } });
    await p.$disconnect();
    await app.close();
  }
  console.log(`\n${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
