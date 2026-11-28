import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';

// Grace/late policy checks: policy absent days, coverage, exemptions, versions. Cleans up everything it creates.
process.env.DEVICE_MODE = 'mock';
process.env.DEVICE_SCHEDULER = 'off';
process.env.ATTENDANCE_SCHEDULER = 'off';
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
  const tag = `P${Date.now().toString(36)}`;
  const users: number[] = [];
  const policyIds: number[] = [];
  let deptId = 0, shiftId = 0;
  const company = await p.company.findUnique({ where: { id: 1 } });
  const at = (s: string) => new Date(`${s}:00+06:00`);

  try {
    const hr = await tok('admin', 'hr@hrm.local');
    const admin = await tok('admin', 'admin@hrm.local');
    const director = await tok('employee', '001');
    const manager = await tok('employee', '002');
    await call('PUT', '/company', admin, { timeZone: 'Asia/Dhaka' });
    deptId = (await call('POST', '/departments', hr, { name: `${tag} Ward` })).json.id;
    shiftId = (await call('POST', '/shifts', hr, { name: `${tag} Day`, type: 'FIXED', startTime: '08:00', endTime: '16:00', graceMinutes: 10 })).json.id;
    const mk = async (name: string, extra: object = {}) => {
      const r = await call('POST', '/employees', hr, { name: `${tag} ${name}`, hiredDate: '2026-01-01', departmentId: deptId, shiftId, ...extra });
      users.push(r.json.employee.user.id);
      return r.json.employee;
    };
    const L = await mk('Late'), G = await mk('Grace'), X = await mk('Except'), E2 = await mk('Strict');
    const EX = await mk('Exempt', { policyExempt: true, policyExemptReason: 'Pilot' });
    const all = [L, G, X, E2, EX];
    const days = (e: any, time: string, ds: number[]) => p.devicePunch.createMany({
      data: ds.flatMap((d) => [`2026-11-${String(d).padStart(2, '0')}T${time}`, `2026-11-${String(d).padStart(2, '0')}T16:00`])
        .map((t) => ({ deviceUserId: e.deviceUserId, userId: e.user.id, punchTime: at(t) })),
    });
    await days(L, '08:30', [2, 3, 4, 5, 6, 7, 9]);
    await p.devicePunch.createMany({ data: [at('2026-10-29T08:30'), at('2026-10-29T16:00'), at('2026-10-30T08:30'), at('2026-10-30T16:00')].map((t) => ({ deviceUserId: L.deviceUserId, userId: L.user.id, punchTime: t })) });
    await days(G, '08:05', [2, 3, 4, 5, 6, 8, 9, 10, 11]);
    await days(X, '08:30', [2, 3, 4]);
    await days(EX, '08:30', [2, 3, 4]);
    await days(E2, '08:30', [2, 3]);
    const rc = async (from: string, to = '2026-11-14') => { for (const e of all) await call('POST', '/attendance/recalculate', hr, { from, to, employeeId: e.id }); };

    // validation and roles
    check('needs someone to cover', (await call('POST', '/attendance-policies', hr, { name: 'X', kind: 'LATE', effectiveFrom: '2026-11-01', appliesToAll: false })).status === 400);
    check('free arrivals only on grace policies', (await call('POST', '/attendance-policies', hr, { name: 'X', kind: 'LATE', effectiveFrom: '2026-11-01', freeCount: 2 })).status === 400);
    check('reset every N days needs N', (await call('POST', '/attendance-policies', hr, { name: 'X', kind: 'LATE', effectiveFrom: '2026-11-01', resetMode: 'EVERY_N_DAYS' })).status === 400);
    check('Director cannot create policies', (await call('POST', '/attendance-policies', director, { name: 'X', kind: 'LATE', effectiveFrom: '2026-11-01' })).status === 403);
    check('Manager cannot see policies', (await call('GET', '/attendance-policies', manager)).status === 403);

    const late = await call('POST', '/attendance-policies', hr, { name: `${tag} Late rule`, kind: 'LATE', effectiveFrom: '2026-11-01', perAbsent: 3, windowUnit: 'MONTHS', windowLength: 1, appliesToAll: false, departmentIds: [deptId], exceptEmployeeIds: [X.id] });
    const strict = await call('POST', '/attendance-policies', hr, { name: `${tag} Strict`, kind: 'LATE', effectiveFrom: '2026-11-01', perAbsent: 1, appliesToAll: false, employeeIds: [E2.id] });
    const grace = await call('POST', '/attendance-policies', hr, { name: `${tag} Grace rule`, kind: 'GRACE', effectiveFrom: '2026-11-01', freeCount: 2, perAbsent: 2, windowUnit: 'WEEKS', windowLength: 1, resetMode: 'NEVER', appliesToAll: false, employeeIds: [G.id] });
    policyIds.push(late.json.id, strict.json.id, grace.json.id);
    check('HR creates late and grace policies', late.status === 201 && strict.status === 201 && grace.status === 201 && grace.json.freeCount === 2);
    check('Director can read policies', (await call('GET', '/attendance-policies', director)).status === 200);

    await rc('2026-10-25');
    // only absences made by this test's policies (other policies may exist in the database)
    const absent = (e: any) => p.policyAbsence.findMany({ where: { employeeId: e.id, policy: { name: { startsWith: tag } } }, orderBy: { date: 'asc' } });
    const ds = (rows: any[]) => rows.map((r) => r.date.toISOString().slice(0, 10)).join();
    const la = await absent(L);
    check('every 3 late days = 1 policy absent, dated on the last arrival', ds(la) === '2026-11-04,2026-11-07');
    check('policy absent day lists the arrivals that caused it', la[0].arrivalDates.map((d: Date) => d.toISOString().slice(0, 10)).join() === '2026-11-02,2026-11-03,2026-11-04');
    check('late days before the effective date do not count', !la.some((a: any) => a.arrivalDates.some((d: Date) => d < new Date('2026-11-01'))));
    check('late days keep their own Late status', (await call('GET', `/attendance/day/${L.id}?date=2026-11-04`, hr)).json.record.status === 'LATE');
    const ga = await absent(G);
    check('grace: free arrivals per week, then every 2 = 1 absent; leftovers carry over', ds(ga) === '2026-11-05,2026-11-10' && ga[1].arrivalDates.length === 2);
    check('Except list: not covered by that policy', (await absent(X)).length === 0);
    check('exempt employee: still Late, never policy absent', (await absent(EX)).length === 0 && (await call('GET', `/attendance/day/${EX.id}?date=2026-11-04`, hr)).json.record.status === 'LATE');
    check('most specific policy wins (employee over department)', ds(await absent(E2)) === '2026-11-02,2026-11-03');

    await rc('2026-10-25');
    check('recalculating again never counts a day twice', ds(await absent(L)) === '2026-11-04,2026-11-07' && (await p.policyAbsence.count({ where: { employeeId: { in: all.map((e) => e.id) }, policy: { name: { startsWith: tag } } } })) === 6);

    const ab = await call('GET', `/attendance?from=2026-11-01&to=2026-11-14&departmentId=${deptId}&view=absent`, hr);
    const mine = ab.json.policyAbsences.filter((a: any) => a.policy.name.startsWith(tag));
    check('Absent report includes policy absent days', mine.length === 6 && ab.json.totals.POLICY_ABSENT === ab.json.policyAbsences.length);
    check('Late report does not mix them in', (await call('GET', `/attendance?from=2026-11-01&to=2026-11-14&departmentId=${deptId}&view=late`, hr)).json.policyAbsences.length === 0);
    const mon = await call('GET', `/attendance/monthly?month=2026-11&departmentId=${deptId}`, hr);
    check('monthly summary has a Policy Absent column', mon.json.rows.find((r: any) => r.employee.id === L.id).policyAbsent === (await p.policyAbsence.count({ where: { employeeId: L.id, date: { gte: new Date('2026-11-01'), lte: new Date('2026-11-30') } } })) && (await absent(L)).length === 2);
    check('day detail shows the policy absent day an arrival belongs to', (await call('GET', `/attendance/day/${L.id}?date=2026-11-03`, hr)).json.policyAbsences[0]?.date === '2026-11-04');

    // versions
    check('changing counted rules needs a new version date', (await call('PATCH', `/attendance-policies/${late.json.id}`, hr, { perAbsent: 2 })).status === 409);
    check('new version must start later', (await call('PATCH', `/attendance-policies/${late.json.id}`, hr, { perAbsent: 2, newVersionFrom: '2026-11-01' })).status === 400);
    const v2 = await call('PATCH', `/attendance-policies/${late.json.id}`, hr, { perAbsent: 2, newVersionFrom: '2026-11-08' });
    policyIds.push(v2.json.id);
    check('new version created from the chosen date', v2.status === 200 && v2.json.version === 2 && v2.json.effectiveFrom === '2026-11-08');
    const list = (await call('GET', '/attendance-policies', hr)).json;
    const lp = list.find((x: any) => x.id === v2.json.id);
    check('policy list shows the current version with its history', lp && lp.versions.length === 2 && !list.some((x: any) => x.id === late.json.id));
    check('old versions cannot be edited', (await call('PATCH', `/attendance-policies/${late.json.id}`, hr, { name: 'X' })).status === 400);
    await days(L, '08:30', [10]);
    check('nothing applied to the past automatically', ds(await absent(L)) === '2026-11-04,2026-11-07');
    await rc('2026-11-08');
    check('Recalculate from date applies the new version; earlier days untouched', ds(await absent(L)) === '2026-11-04,2026-11-07,2026-11-10');

    // activate / deactivate / delete
    await call('POST', `/attendance-policies/${grace.json.id}/deactivate`, hr);
    await rc('2026-11-01');
    check('deactivated policy makes no absent days', (await absent(G)).length === 0);
    await call('POST', `/attendance-policies/${grace.json.id}/activate`, hr);
    await rc('2026-11-01');
    check('activated again', (await absent(G)).length === 2);
    check('a policy that made absent days cannot be deleted', (await call('DELETE', `/attendance-policies/${grace.json.id}`, hr)).status === 409);
    const unused = await call('POST', '/attendance-policies', hr, { name: `${tag} Unused`, kind: 'GRACE', effectiveFrom: '2026-12-01', appliesToAll: false, employeeIds: [G.id] });
    policyIds.push(unused.json.id);
    check('an unused policy can be edited in place and deleted', (await call('PATCH', `/attendance-policies/${unused.json.id}`, hr, { perAbsent: 5 })).json.perAbsent === 5 && (await call('DELETE', `/attendance-policies/${unused.json.id}`, hr)).status === 200);

    const actions = (await p.auditLog.findMany({ where: { entity: 'AttendancePolicy', createdAt: { gte: new Date(Date.now() - 600_000) } }, select: { action: true } })).map((a) => a.action);
    check('audit log has policy created, versioned, updated, deactivated, activated, deleted',
      ['POLICY_CREATED', 'POLICY_VERSION_CREATED', 'POLICY_UPDATED', 'POLICY_DEACTIVATED', 'POLICY_ACTIVATED', 'POLICY_DELETED'].every((a) => actions.includes(a)));
  } finally {
    await p.attendancePolicy.deleteMany({ where: { OR: [{ id: { in: policyIds } }, { seriesId: { in: policyIds } }] } });
    await p.company.update({ where: { id: 1 }, data: { timeZone: company?.timeZone ?? null } });
    await p.devicePunch.deleteMany({ where: { userId: { in: users } } });
    await p.employee.deleteMany({ where: { userId: { in: users } } });
    await p.user.deleteMany({ where: { id: { in: users } } });
    if (shiftId) await p.shift.deleteMany({ where: { id: shiftId } });
    if (deptId) await p.department.deleteMany({ where: { id: deptId } });
    await p.$disconnect();
    await app.close();
  }
  console.log(`\n${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
