import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { AppEvents } from '../src/events/app-events';

// Attendance checks: daily status rules, views, monthly summary, corrections. Cleans up everything it creates.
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
  const tag = `A${Date.now().toString(36)}`;
  const users: number[] = [];
  let deptId = 0, holidayId = 0;
  const shiftIds: number[] = [];
  const company = await p.company.findUnique({ where: { id: 1 } });
  const mgrEmp = await p.employee.findFirst({ where: { user: { employeeId: '002' } } });
  const at = (s: string) => new Date(`${s}:00+06:00`); // Asia/Dhaka
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  try {
    const hr = await tok('admin', 'hr@hrm.local');
    const admin = await tok('admin', 'admin@hrm.local');
    const director = await tok('employee', '001');
    const manager = await tok('employee', '002');
    const employee = await tok('employee', '004');
    await call('PUT', '/company', admin, { timeZone: 'Asia/Dhaka' });

    deptId = (await call('POST', '/departments', hr, { name: `${tag} Ward` })).json.id;
    const day = (await call('POST', '/shifts', hr, { name: `${tag} Day`, type: 'FIXED', startTime: '08:00', endTime: '16:00', graceMinutes: 10, weeklyOffDays: [5] })).json;
    const night = (await call('POST', '/shifts', hr, { name: `${tag} Night`, type: 'FIXED', startTime: '22:00', endTime: '06:00', graceMinutes: 5 })).json;
    const flex = (await call('POST', '/shifts', hr, { name: `${tag} Flex`, type: 'FLEXIBLE', requiredMinutes: 480 })).json;
    shiftIds.push(day.id, night.id, flex.id);
    const mk = async (name: string, shiftId: number) => {
      const r = await call('POST', '/employees', hr, { name: `${tag} ${name}`, hiredDate: '2026-01-01', departmentId: deptId, shiftId });
      users.push(r.json.employee.user.id);
      return r.json.employee;
    };
    const A = await mk('Day', day.id), B = await mk('Night', night.id), C = await mk('Flex', flex.id);
    const punch = (e: any, ...times: string[]) => p.devicePunch.createMany({ data: times.map((t) => ({ deviceUserId: e.deviceUserId, userId: e.user.id, punchTime: at(t) })) });

    await punch(A, '2026-11-02T07:55', '2026-11-02T07:56', '2026-11-02T16:05', '2026-11-03T08:07', '2026-11-03T16:00', '2026-11-04T08:30', '2026-11-04T16:00',
      '2026-11-05T08:00', '2026-11-05T11:00', '2026-11-06T09:00', '2026-11-06T13:00', '2026-11-08T08:00');
    await punch(B, '2026-11-02T22:03', '2026-11-03T06:00');
    await punch(C, '2026-11-02T10:00', '2026-11-02T18:00', '2026-11-03T10:00', '2026-11-03T15:00', '2026-11-04T10:00', '2026-11-04T12:00');
    holidayId = (await call('POST', '/holidays', hr, { name: `${tag} Holiday`, startDate: '2026-11-09' })).json.id;

    check('Director cannot recalculate', (await call('POST', '/attendance/recalculate', director, { from: '2026-11-01' })).status === 403);
    const rc = await call('POST', '/attendance/recalculate', hr, { from: '2026-11-01', to: '2026-11-14' });
    check('HR recalculates a date range', rc.status === 201 && rc.json.days > 0);

    const list = await call('GET', `/attendance?from=2026-11-01&to=2026-11-14&departmentId=${deptId}`, hr);
    check('attendance report lists the department', list.status === 200 && list.json.timeZone === 'Asia/Dhaka');
    const rec = (e: any, d: string) => list.json.rows.find((r: any) => r.employeeId === e.id && r.date === d);
    const a2 = rec(A, '2026-11-02');
    check('on time = Present; double press counted once; overtime past shift length', a2.status === 'PRESENT' && a2.punchCount === 2 && a2.workMinutes === 490 && a2.overtimeMinutes === 10 && a2.lateMinutes === 0);
    check('within grace = Grace', rec(A, '2026-11-03').status === 'GRACE' && rec(A, '2026-11-03').lateMinutes === 7);
    check('after grace = Late', rec(A, '2026-11-04').status === 'LATE' && rec(A, '2026-11-04').lateMinutes === 30);
    check('under half the shift = Half day, with early-out minutes', rec(A, '2026-11-05').status === 'HALF_DAY' && rec(A, '2026-11-05').earlyOutMinutes === 300);
    check('punch on weekly off = Holiday duty, all overtime', rec(A, '2026-11-06').status === 'HOLIDAY_DUTY' && rec(A, '2026-11-06').overtimeMinutes === 240);
    check('no punch on a working day = Absent', rec(A, '2026-11-07').status === 'ABSENT');
    check('single punch = missing punch', rec(A, '2026-11-08').missingPunch === true && rec(A, '2026-11-08').checkOut === null);
    check('government holiday = Holiday', rec(A, '2026-11-09').status === 'HOLIDAY' && rec(A, '2026-11-09').holidayName === `${tag} Holiday`);
    check('weekly off without punch = Weekly off', rec(A, '2026-11-13').status === 'WEEKLY_OFF');
    check('days before hire are not listed', !rec(A, '2025-12-31'));
    const b2 = rec(B, '2026-11-02');
    check('overnight shift: check-out next morning belongs to the start date', b2.status === 'GRACE' && b2.workMinutes === 477 && b2.lateMinutes === 3);
    check('next night without punches = Absent', rec(B, '2026-11-03').status === 'ABSENT');
    check('flexible: full hours = Present, no late rules', rec(C, '2026-11-02').status === 'PRESENT' && rec(C, '2026-11-02').lateMinutes === 0);
    check('flexible: under required hours = Short hours', rec(C, '2026-11-03').status === 'SHORT_HOURS');
    check('flexible: under half = Half day', rec(C, '2026-11-04').status === 'HALF_DAY');
    check('totals by status', list.json.totals.ABSENT >= 2 && list.json.totals.HOLIDAY === 3);

    const v = async (view: string) => (await call('GET', `/attendance?from=2026-11-01&to=2026-11-14&departmentId=${deptId}&view=${view}`, hr)).json.rows;
    check('Late view', (await v('late')).every((r: any) => r.status === 'LATE') && (await v('late')).length === 1);
    check('Overtime view', (await v('overtime')).length === 2);
    check('Missing punch view', (await v('missing')).length === 1);
    check('Absent view', (await v('absent')).every((r: any) => r.status === 'ABSENT'));
    check('range longer than 93 days rejected', (await call('GET', '/attendance?from=2026-01-01&to=2026-11-14', hr)).status === 400);

    const mon = await call('GET', `/attendance/monthly?month=2026-11&departmentId=${deptId}`, hr);
    const ma = mon.json.rows.find((r: any) => r.employee.id === A.id);
    check('monthly summary per employee', mon.status === 200 && mon.json.days === 30 && ma.counts.LATE === 1 && ma.counts.GRACE === 1 && ma.counts.HOLIDAY_DUTY === 1 && ma.overtimeMinutes === 250 && ma.missingPunch === 1);
    check('bad month rejected', (await call('GET', '/attendance/monthly?month=2026-13', hr)).status === 400);

    // who sees what
    check('employee sees only themselves', (await call('GET', `/attendance?from=2026-11-01&to=2026-11-14&employeeId=${A.id}`, employee)).json.rows.length === 0);
    check('employee cannot open another person\'s day', (await call('GET', `/attendance/day/${A.id}?date=2026-11-02`, employee)).status === 404);
    check('manager outside the department sees none of it', (await call('GET', `/attendance?from=2026-11-01&to=2026-11-14&departmentId=${deptId}`, manager)).json.rows.length === 0);
    check('Director sees hospital-wide', (await call('GET', `/attendance?from=2026-11-01&to=2026-11-14&departmentId=${deptId}`, director)).json.rows.length === list.json.rows.length);
    const dd = await call('GET', `/attendance/day/${A.id}?date=2026-11-02`, hr);
    check('day detail shows raw punches', dd.status === 200 && dd.json.punches.length === 3 && dd.json.record.status === 'PRESENT');

    // corrections
    check('employee cannot request corrections', (await call('POST', '/attendance/corrections', employee, { employeeId: A.id, date: '2026-11-07', checkIn: '08:00', reason: 'x' })).status === 403);
    check('a correction needs a reason', (await call('POST', '/attendance/corrections', hr, { employeeId: A.id, date: '2026-11-07', checkIn: '08:00', reason: ' ' })).status === 400);
    check('a correction needs a time or status', (await call('POST', '/attendance/corrections', hr, { employeeId: A.id, date: '2026-11-07', reason: 'Forgot' })).status === 400);
    check('no corrections for future dates', (await call('POST', '/attendance/corrections', hr, { employeeId: A.id, date: '2099-01-01', checkIn: '08:00', reason: 'x' })).status === 400);
    const fix = await call('POST', '/attendance/corrections', hr, { employeeId: A.id, date: '2026-11-07', checkIn: '08:00', checkOut: '16:00', reason: 'Device was down' });
    check('HR manual punches apply at once', fix.status === 201 && fix.json.status === 'APPROVED');
    const a7 = (await call('GET', `/attendance/day/${A.id}?date=2026-11-07`, hr)).json;
    check('day re-evaluated from manual punches', a7.record.status === 'PRESENT' && a7.punches.every((x: any) => x.source === 'MANUAL'));
    const ov = await call('POST', '/attendance/corrections', hr, { employeeId: C.id, date: '2026-11-04', setStatus: 'PRESENT', reason: 'Approved training day' });
    check('HR status override', ov.status === 201 && (await call('GET', `/attendance/day/${C.id}?date=2026-11-04`, hr)).json.record.isManual === true);
    await call('POST', '/attendance/recalculate', hr, { from: '2026-11-04', to: '2026-11-04' });
    check('recalculate leaves corrected days alone', (await call('GET', `/attendance/day/${C.id}?date=2026-11-04`, hr)).json.record.status === 'PRESENT');

    await p.employee.update({ where: { id: mgrEmp!.id }, data: { departmentId: deptId } });
    check('manager cannot correct their own attendance', (await call('POST', '/attendance/corrections', manager, { employeeId: mgrEmp!.id, date: '2026-11-03', checkIn: '08:00', reason: 'x' })).status === 403);
    const req = await call('POST', '/attendance/corrections', manager, { employeeId: B.id, date: '2026-11-03', checkIn: '22:00', checkOut: '06:00', reason: 'Device offline at night' });
    check('manager request waits for HR', req.status === 201 && req.json.status === 'PENDING' && (await call('GET', `/attendance/day/${B.id}?date=2026-11-03`, hr)).json.record.status === 'ABSENT');
    check('manager cannot approve', (await call('POST', `/attendance/corrections/${req.json.id}/approve`, manager, {})).status === 403);
    check('HR sees the pending request', (await call('GET', '/attendance/corrections?status=PENDING', hr)).json.some((c: any) => c.id === req.json.id && c.requestedBy));
    check('manager sees their own request', (await call('GET', '/attendance/corrections', manager)).json.some((c: any) => c.id === req.json.id));
    check('HR approves', (await call('POST', `/attendance/corrections/${req.json.id}/approve`, hr, { note: 'ok' })).json.status === 'APPROVED');
    const b3 = (await call('GET', `/attendance/day/${B.id}?date=2026-11-03`, hr)).json.record;
    check('approved overnight correction: check-out lands next morning', b3.status === 'PRESENT' && b3.workMinutes === 480);
    check('cannot decide twice', (await call('POST', `/attendance/corrections/${req.json.id}/reject`, hr, { note: 'no' })).status === 400);
    const req2 = await call('POST', '/attendance/corrections', manager, { employeeId: A.id, date: '2026-11-04', setStatus: 'PRESENT', reason: 'Traffic' });
    check('reject needs a reason', (await call('POST', `/attendance/corrections/${req2.json.id}/reject`, hr, {})).status === 400);
    check('HR rejects with a reason; day unchanged', (await call('POST', `/attendance/corrections/${req2.json.id}/reject`, hr, { note: 'Not allowed' })).json.status === 'REJECTED'
      && (await call('GET', `/attendance/day/${A.id}?date=2026-11-04`, hr)).json.record.status === 'LATE');

    // automatic processing
    await punch(A, '2026-11-10T08:00', '2026-11-10T16:00');
    await p.attendance.deleteMany({ where: { employeeId: A.id, date: new Date('2026-11-10') } });
    app.get(AppEvents).emit('punches.added', { punches: [{ userId: A.user.id, punchTime: at('2026-11-10T08:00') }] });
    await wait(1500);
    check('new punches are processed automatically', (await call('GET', `/attendance/day/${A.id}?date=2026-11-10`, hr)).json.record?.status === 'PRESENT');
    await call('PATCH', `/holidays/${holidayId}`, hr, { startDate: '2026-11-11' });
    await wait(1500);
    check('moving a holiday re-processes both dates',
      (await call('GET', `/attendance/day/${A.id}?date=2026-11-09`, hr)).json.record?.status === 'ABSENT' && (await call('GET', `/attendance/day/${A.id}?date=2026-11-11`, hr)).json.record?.status === 'HOLIDAY');

    const actions = (await p.auditLog.findMany({ where: { entity: 'Attendance', createdAt: { gte: new Date(Date.now() - 600_000) } }, select: { action: true } })).map((a) => a.action);
    check('audit log has recalculation and corrections', ['ATTENDANCE_RECALCULATED', 'ATTENDANCE_CORRECTED', 'ATTENDANCE_CORRECTION_REQUESTED', 'ATTENDANCE_CORRECTION_APPROVED', 'ATTENDANCE_CORRECTION_REJECTED'].every((a) => actions.includes(a)));
  } finally {
    await wait(300);
    if (mgrEmp) await p.employee.update({ where: { id: mgrEmp.id }, data: { departmentId: mgrEmp.departmentId } });
    await p.company.update({ where: { id: 1 }, data: { timeZone: company?.timeZone ?? null } });
    await p.devicePunch.deleteMany({ where: { userId: { in: users } } });
    await p.employee.deleteMany({ where: { userId: { in: users } } });
    await p.user.deleteMany({ where: { id: { in: users } } });
    await p.shift.deleteMany({ where: { id: { in: shiftIds } } });
    if (deptId) await p.department.deleteMany({ where: { id: deptId } });
    if (holidayId) await p.holiday.deleteMany({ where: { id: holidayId } });
    await p.$disconnect();
    await app.close();
  }
  console.log(`\n${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
