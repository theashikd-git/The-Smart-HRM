import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';

// Roster checks: view scope, save rules, past-date approvals, approve/reject, attendance follows the roster. Cleans up after itself.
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
  const tag = `R${Date.now().toString(36)}`;
  const users: number[] = [];
  const shiftIds: number[] = [];
  const deptIds: number[] = [];
  const company = await p.company.findUnique({ where: { id: 1 } });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const add = (s: string, k: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return ymd(d); };
  const dow = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();
  const att = async (employeeId: number, date: string) =>
    (await p.attendance.findUnique({ where: { employeeId_date: { employeeId, date: new Date(`${date}T00:00:00Z`) } } }))?.status;
  const row = (employeeId: number, date: string) => p.rosterEntry.findUnique({ where: { employeeId_date: { employeeId, date: new Date(`${date}T00:00:00Z`) } } });

  try {
    const hr = await tok('admin', 'hr@hrm.local');
    const admin = await tok('admin', 'admin@hrm.local');
    const director = await tok('employee', '001');
    await call('PUT', '/company', admin, { timeZone: 'Asia/Dhaka' });
    const mkDept = async (name: string) => { const id = (await call('POST', '/departments', hr, { name: `${tag} ${name}` })).json.id; deptIds.push(id); return id; };
    const deptId = await mkDept('Ward');
    const otherDept = await mkDept('Lab');
    const mkShift = async (name: string, body: object) => { const r = await call('POST', '/shifts', hr, { name: `${tag} ${name}`, type: 'FIXED', weeklyOffDays: [5, 6], ...body }); shiftIds.push(r.json.id); return r.json.id as number; };
    const A = await mkShift('Morning', { startTime: '08:00', endTime: '14:00', departmentId: deptId });
    const B = await mkShift('Evening', { startTime: '14:00', endTime: '20:00', departmentId: deptId });
    const X = await mkShift('Lab', { startTime: '09:00', endTime: '17:00', departmentId: otherDept });
    const Off = await mkShift('Old', { startTime: '09:00', endTime: '17:00', departmentId: deptId });
    await call('PATCH', `/shifts/${Off}`, hr, { isActive: false });
    const mk = async (name: string, extra: object) => {
      const r = await call('POST', '/employees', hr, { name: `${tag} ${name}`, shiftId: A, hiredDate: '2023-01-01', ...extra });
      users.push(r.json.employee.user.id);
      const pw = 'Roster@12345';
      const t1 = (await loginEmp(r.json.employee.employeeId, r.json.temporaryPassword)).json.accessToken;
      await call('POST', '/auth/change-password', t1, { currentPassword: r.json.temporaryPassword, newPassword: pw });
      return { ...r.json.employee, token: (await loginEmp(r.json.employee.employeeId, pw)).json.accessToken as string };
    };
    const Mgr = await mk('Manager', { role: 'MANAGER', departmentId: deptId });
    const Sup = await mk('Supervisor', { role: 'SUPERVISOR', departmentId: deptId });
    const Emp = await mk('Nurse', { departmentId: deptId });
    const Emp2 = await mk('Aide', { departmentId: deptId });
    const Out = await mk('Tech', { departmentId: otherDept, shiftId: X });

    const v0 = await call('GET', `/roster?from=2026-11-01&to=2026-11-30&departmentId=${deptId}`, hr);
    const today = v0.json.today as string;
    // a past Friday (the shifts' weekly off) and a past Monday, at least a week back
    let fri = add(today, -7); while (dow(fri) !== 5) fri = add(fri, -1);
    const mon = add(fri, -4), tue = add(fri, -3), wed = add(fri, -2), thu = add(fri, -1);
    const future = add(today, 3);
    const from = add(fri, -10), to = add(today, 5);

    // ---- view
    check('HR sees the department roster with shifts and today', v0.status === 200 && v0.json.employees.length === 4 && v0.json.shifts.some((s: any) => s.id === A) && v0.json.canEdit === true && v0.json.pastApplies === true);
    check('inactive shifts are not offered', !v0.json.shifts.some((s: any) => s.id === Off));
    check('more than 62 days rejected', (await call('GET', '/roster?from=2026-01-01&to=2026-04-01', hr)).status === 400);
    check('from after to rejected', (await call('GET', '/roster?from=2026-11-10&to=2026-11-01', hr)).status === 400);
    const vm = await call('GET', `/roster?from=${from}&to=${to}`, Mgr.token);
    check('Manager sees only their department', vm.status === 200 && vm.json.employees.some((e: any) => e.id === Emp.id) && !vm.json.employees.some((e: any) => e.id === Out.id) && vm.json.pastApplies === false);
    const ve = await call('GET', `/roster?from=${from}&to=${to}`, Emp.token);
    check('Employee sees only their own row, read only', ve.status === 200 && ve.json.employees.length === 1 && ve.json.employees[0].id === Emp.id && ve.json.canEdit === false);
    check('Director can view the whole roster', (await call('GET', `/roster?from=${from}&to=${to}`, director)).json.employees.some((e: any) => e.id === Out.id));

    // ---- save rules
    const save = (t: string, changes: object[], reason?: string) => call('PUT', '/roster', t, { changes, ...(reason ? { reason } : {}) });
    check('Employee cannot change the roster', (await save(Emp.token, [{ employeeId: Emp.id, date: future, action: 'OFF' }])).status === 403);
    check('Director cannot change the roster', (await save(director, [{ employeeId: Emp.id, date: future, action: 'OFF' }])).status === 403);
    const f1 = await save(Mgr.token, [{ employeeId: Emp.id, date: future, action: 'SHIFT', shiftId: B }, { employeeId: Emp2.id, date: future, action: 'OFF' }]);
    check('Manager: future days take effect at once', f1.status === 200 && f1.json.applied === 2 && (await row(Emp.id, future))?.state === 'ACTIVE');
    check('saving the same again changes nothing', (await save(Mgr.token, [{ employeeId: Emp.id, date: future, action: 'SHIFT', shiftId: B }])).json.unchanged === 1);
    check('Manager cannot roster another department', (await save(Mgr.token, [{ employeeId: Out.id, date: future, action: 'OFF' }])).status === 403);
    check('Supervisor cannot roster their Manager', (await save(Sup.token, [{ employeeId: Mgr.id, date: future, action: 'OFF' }])).status === 403);
    check("another department's shift rejected", (await save(hr, [{ employeeId: Emp.id, date: future, action: 'SHIFT', shiftId: X }])).status === 400);
    check('inactive shift rejected', (await save(hr, [{ employeeId: Emp.id, date: future, action: 'SHIFT', shiftId: Off }])).status === 400);
    check('SHIFT needs a shift', (await save(hr, [{ employeeId: Emp.id, date: future, action: 'SHIFT' }])).status === 400);
    check('the same day twice rejected', (await save(hr, [{ employeeId: Emp.id, date: future, action: 'OFF' }, { employeeId: Emp.id, date: future, action: 'CLEAR' }])).status === 400);
    check('past date needs a reason (also for HR)', (await save(hr, [{ employeeId: Emp.id, date: fri, action: 'OFF' }])).status === 400 && (await save(Mgr.token, [{ employeeId: Emp.id, date: fri, action: 'OFF' }])).status === 400);
    const fc = await save(Mgr.token, [{ employeeId: Emp2.id, date: future, action: 'CLEAR' }]);
    check('clearing a future day takes effect at once', fc.json.cleared === 1 && !(await row(Emp2.id, future)));

    // ---- attendance follows the roster (after HR recalculation of the base days)
    await call('POST', '/attendance/recalculate', hr, { from: mon, to: fri });
    await wait(300);
    check('without roster: Friday is the weekly off, Monday a working day', (await att(Emp.id, fri)) === 'WEEKLY_OFF' && (await att(Emp.id, mon)) === 'ABSENT');

    // ---- Manager past change -> pending -> approve
    const p1 = await save(Mgr.token, [{ employeeId: Emp.id, date: fri, action: 'SHIFT', shiftId: A }], 'Covered the Friday ward round');
    const r1 = await row(Emp.id, fri);
    check('Manager past change waits as Pending', p1.json.pending === 1 && r1?.state === 'PENDING' && r1.prevExists === false && r1.reason === 'Covered the Friday ward round');
    await wait(300);
    check('a pending duty does not change attendance yet', (await att(Emp.id, fri)) === 'WEEKLY_OFF');
    check('Manager cannot open the approvals queue', (await call('GET', '/roster/approvals', Mgr.token)).status === 403);
    // a Manager given roster.approve sees only their own scope and never decides their own request
    await call('PUT', '/permissions', admin, { changes: [{ role: 'MANAGER', permission: 'roster.approve', allowed: true }] });
    try {
      const mq = (await call('GET', '/roster/approvals', Mgr.token)).json as any[];
      check('Manager with roster.approve does not see their own request', Array.isArray(mq) && !mq.some((x) => x.id === r1!.id));
      const md = await call('POST', '/roster/approvals/decide', Mgr.token, { items: [{ id: r1!.id }], approve: true });
      check('Manager with roster.approve cannot approve their own request', md.json.notAllowed === 1 && md.json.done === 0 && (await row(Emp.id, fri))?.state === 'PENDING');
    } finally {
      await call('PUT', '/permissions', admin, { changes: [{ role: 'MANAGER', permission: 'roster.approve', allowed: false }] });
    }
    check('roster dates must be YYYY-MM-DD', (await call('GET', `/roster?from=${from.replace(/-/g, '')}&to=${to}`, hr)).status === 400);
    let q = (await call('GET', `/roster/approvals?departmentId=${deptId}`, hr)).json as any[];
    const q1 = q.find((x) => x.id === r1!.id);
    check('HR queue shows the request: new duty, who asked, reason', !!q1 && q1.kind === 'NEW' && q1.requestedBy === `${tag} Manager` && q1.shift.id === A && q1.employee.name === `${tag} Nurse`);
    check('pending count', (await call('GET', '/roster/approvals/count', hr)).json.pending >= 1);
    const stale = await call('POST', '/roster/approvals/decide', hr, { items: [{ id: r1!.id, at: '2020-01-01T00:00:00.000Z' }], approve: true });
    check('a decision on an outdated view is skipped', stale.status === 201 && stale.json.changed === 1 && (await row(Emp.id, fri))?.state === 'PENDING');
    const d1 = await call('POST', '/roster/approvals/decide', hr, { items: [{ id: r1!.id, at: q1.updatedAt }], approve: true });
    check('HR approves: the duty is in effect', d1.json.done === 1 && (await row(Emp.id, fri))?.state === 'ACTIVE');
    await wait(500);
    check('attendance: a rostered weekly-off day becomes a working day', (await att(Emp.id, fri)) === 'ABSENT');
    check('approving again is harmless', (await call('POST', '/roster/approvals/decide', hr, { items: [{ id: r1!.id }], approve: true })).json.alreadySettled === 1);

    // ---- change -> reject restores the old duty
    await save(Mgr.token, [{ employeeId: Emp.id, date: fri, action: 'SHIFT', shiftId: B }], 'Swap');
    q = (await call('GET', '/roster/approvals', hr)).json;
    const q2 = q.find((x) => x.employee.id === Emp.id && x.date === fri);
    check('a change shows what it replaces', q2?.kind === 'CHANGE' && q2.prevShift?.id === A && q2.shift.id === B);
    await call('POST', '/roster/approvals/decide', hr, { items: [{ id: q2.id }], approve: false, note: 'No' });
    const r2 = await row(Emp.id, fri);
    check('reject brings the previous duty back', r2?.state === 'ACTIVE' && r2.shiftId === A && !r2.prevExists);

    // ---- clear -> removal pending -> reject, then approve
    const c1 = await save(Mgr.token, [{ employeeId: Emp.id, date: fri, action: 'CLEAR' }], 'Not needed');
    check('clearing a past duty waits as Removal pending', c1.json.removalPending === 1 && (await row(Emp.id, fri))?.state === 'REMOVAL_PENDING');
    q = (await call('GET', '/roster/approvals', hr)).json;
    const q3 = q.find((x) => x.employee.id === Emp.id && x.date === fri);
    check('the queue shows it as a clear request', q3?.kind === 'CLEAR');
    await call('POST', '/roster/approvals/decide', hr, { items: [{ id: q3.id }], approve: false });
    check('rejecting a clear keeps the duty', (await row(Emp.id, fri))?.state === 'ACTIVE');
    await save(Mgr.token, [{ employeeId: Emp.id, date: fri, action: 'CLEAR' }], 'Not needed');
    const q4 = (await call('GET', '/roster/approvals', hr)).json.find((x: any) => x.employee.id === Emp.id && x.date === fri);
    await call('POST', '/roster/approvals/decide', hr, { items: [{ id: q4.id }], approve: true });
    await wait(500);
    check('approving a clear removes the duty; attendance goes back to weekly off', !(await row(Emp.id, fri)) && (await att(Emp.id, fri)) === 'WEEKLY_OFF');

    // ---- HR past change applies at once; rostered day off
    const h1 = await save(hr, [{ employeeId: Emp2.id, date: mon, action: 'OFF' }], 'Swapped day off');
    await wait(500);
    check('HR past change applies at once; a rostered day off is a weekly off', h1.json.applied === 1 && (await row(Emp2.id, mon))?.state === 'ACTIVE' && (await att(Emp2.id, mon)) === 'WEEKLY_OFF');

    // ---- withdraw and override
    await save(Mgr.token, [{ employeeId: Emp2.id, date: tue, action: 'SHIFT', shiftId: B }], 'Extra cover');
    const w = await save(Mgr.token, [{ employeeId: Emp2.id, date: tue, action: 'CLEAR' }], 'Changed my mind');
    check('clearing your own pending new duty withdraws it', w.json.cleared === 1 && !(await row(Emp2.id, tue)));
    await save(Mgr.token, [{ employeeId: Emp.id, date: wed, action: 'SHIFT', shiftId: B }], 'Cover');
    const o = await save(hr, [{ employeeId: Emp.id, date: wed, action: 'OFF' }], 'HR decides');
    const ro = await row(Emp.id, wed);
    check('an HR change settles a waiting request', o.json.applied === 1 && ro?.state === 'ACTIVE' && ro.isOff);

    // ---- bulk decide
    await save(Mgr.token, [mon, tue, thu].map((d) => ({ employeeId: Emp.id, date: d, action: 'SHIFT', shiftId: B })), 'Bulk');
    const bulk = (await call('GET', `/roster/approvals?departmentId=${deptId}`, hr)).json.filter((x: any) => x.employee.id === Emp.id);
    const bd = await call('POST', '/roster/approvals/decide', hr, { items: bulk.map((x: any) => ({ id: x.id, at: x.updatedAt })), approve: true });
    check('approve many at once', bulk.length === 3 && bd.json.done === 3);

    // ---- view shows entries, attendance dots, safety
    const v2 = await call('GET', `/roster?from=${from}&to=${to}&departmentId=${deptId}`, hr);
    check('view returns entries and past attendance', v2.json.entries.some((e: any) => e.employeeId === Emp.id && e.date === mon && e.shiftId === B) && v2.json.attendance.some((a: any) => a.employeeId === Emp.id && a.date === fri));
    check('a shift used in the roster cannot be deleted', (await call('DELETE', `/shifts/${B}`, hr)).status === 409);
    const logs = await p.auditLog.findMany({ where: { action: { in: ['ROSTER_SAVED', 'ROSTER_APPROVED', 'ROSTER_REJECTED'] }, createdAt: { gte: new Date(Date.now() - 600_000) } }, select: { action: true } });
    check('audit log has saves, approvals and rejections', ['ROSTER_SAVED', 'ROSTER_APPROVED', 'ROSTER_REJECTED'].every((a) => logs.some((l) => l.action === a)));
  } finally {
    await wait(500);
    await p.company.update({ where: { id: 1 }, data: { timeZone: company?.timeZone ?? null } });
    await p.employee.deleteMany({ where: { userId: { in: users } } });
    await p.user.deleteMany({ where: { id: { in: users } } });
    await p.shift.deleteMany({ where: { id: { in: shiftIds } } });
    await p.department.deleteMany({ where: { id: { in: deptIds } } });
    await p.$disconnect();
    await app.close();
  }
  console.log(`\n${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
