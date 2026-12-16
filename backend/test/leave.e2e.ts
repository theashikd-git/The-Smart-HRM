import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';

// Leave checks: balances, day counting, approval chain, on behalf, cancellation, special types, attendance. Cleans up after itself.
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
  const tag = `L${Date.now().toString(36)}`;
  const users: number[] = [];
  const typeIds: number[] = [];
  let deptId = 0, shiftId = 0, holidayId = 0;
  const company = await p.company.findUnique({ where: { id: 1 } });
  const at = (s: string) => new Date(`${s}:00+06:00`);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  try {
    const hr = await tok('admin', 'hr@hrm.local');
    const admin = await tok('admin', 'admin@hrm.local');
    const director = await tok('employee', '001');
    const manager002 = await tok('employee', '002');
    await call('PUT', '/company', admin, { timeZone: 'Asia/Dhaka' });
    deptId = (await call('POST', '/departments', hr, { name: `${tag} Ward` })).json.id;
    shiftId = (await call('POST', '/shifts', hr, { name: `${tag} Day`, type: 'FIXED', startTime: '08:00', endTime: '16:00', weeklyOffDays: [5, 6] })).json.id;
    const mk = async (name: string, extra: object) => {
      const r = await call('POST', '/employees', hr, { name: `${tag} ${name}`, shiftId, ...extra });
      users.push(r.json.employee.user.id);
      const pw = 'Leave@12345';
      const t1 = (await loginEmp(r.json.employee.employeeId, r.json.temporaryPassword)).json.accessToken;
      await call('POST', '/auth/change-password', t1, { currentPassword: r.json.temporaryPassword, newPassword: pw });
      const token = (await loginEmp(r.json.employee.employeeId, pw)).json.accessToken as string;
      return { ...r.json.employee, token };
    };
    const Mgr = await mk('Manager', { role: 'MANAGER', hiredDate: '2020-01-01', departmentId: deptId });
    const Sup = await mk('Supervisor', { role: 'SUPERVISOR', hiredDate: '2021-01-01', departmentId: deptId });
    const Emp = await mk('Nurse', { hiredDate: '2023-01-15', departmentId: deptId, reportsToId: Sup.id, leaveCategory: 'PERMANENT' });
    const Emp2 = await mk('Trainee', { hiredDate: '2026-03-01', departmentId: deptId, reportsToId: Sup.id, leaveCategory: 'PROVISION' });
    const Emp3 = await mk('Floater', { hiredDate: '2024-01-01', leaveCategory: 'PERMANENT' });

    // ---- setup: types, policy, workflow
    const mkType = async (body: object) => { const r = await call('POST', '/leave/types', hr, body); typeIds.push(r.json.id); return r.json; };
    const casual = await mkType({ name: `${tag} Casual` });
    const annual = await mkType({ name: `${tag} Annual` });
    const unpaid = await mkType({ name: `${tag} Unpaid`, kind: 'UNPAID' });
    const comp = await mkType({ name: `${tag} Comp`, kind: 'COMPENSATORY' });
    const mat = await mkType({ name: `${tag} Maternity`, kind: 'MATERNITY', allowHalfDay: false, requiresDocument: true });
    check('HR adds leave types; unpaid is never paid', !!casual.id && unpaid.isPaid === false);
    check('duplicate leave type name rejected', (await call('POST', '/leave/types', hr, { name: `${tag} Casual` })).status === 409);
    check('Director cannot add leave types', (await call('POST', '/leave/types', director, { name: `${tag} X` })).status === 403);
    check('carry-forward needs a maximum', (await call('PUT', '/leave/policies', hr, { cells: [{ leaveTypeId: annual.id, category: 'PERMANENT', daysPerYear: 5, carryForward: true }] })).status === 400);
    const pol = await call('PUT', '/leave/policies', hr, { cells: [
      { leaveTypeId: casual.id, category: 'PERMANENT', daysPerYear: 3 },
      { leaveTypeId: annual.id, category: 'PERMANENT', daysPerYear: 5, carryForward: true, maxCarryForward: 2 },
      { leaveTypeId: mat.id, category: 'PERMANENT', daysPerYear: 112 },
      { leaveTypeId: mat.id, category: 'PROVISION', daysPerYear: 112 },
    ] });
    check('HR saves the leave policy per category', pol.status === 200 && pol.json.some((c: any) => c.leaveTypeId === annual.id && c.maxCarryForward === 2));
    check('Director can read the leave policy, not change it', (await call('GET', '/leave/policies', director)).status === 200 && (await call('PUT', '/leave/policies', director, { cells: [] })).status === 403);

    check('workflow: specific person needs a person', (await call('PUT', `/leave/workflows/${deptId}`, hr, { tiers: [{ type: 'USER' }] })).status === 400);
    check('workflow: an Employee cannot be an approver', (await call('PUT', `/leave/workflows/${deptId}`, hr, { tiers: [{ type: 'USER', userId: Emp.user.id }] })).status === 400);
    check('workflow: reporting superior only once', (await call('PUT', `/leave/workflows/${deptId}`, hr, { tiers: [{ type: 'REPORTS_TO' }, { type: 'REPORTS_TO' }] })).status === 409);
    const wf = await call('PUT', `/leave/workflows/${deptId}`, hr, { tiers: [{ type: 'REPORTS_TO' }, { type: 'USER', userId: Mgr.user.id }] });
    check('HR sets a two-tier approval chain', wf.status === 200 && wf.json.leaveTiers.length === 2);

    // ---- balances
    await p.leaveRequest.create({ data: { employeeId: Emp.id, leaveTypeId: annual.id, startDate: new Date('2025-06-10'), endDate: new Date('2025-06-10'), days: 1, reason: 'old', status: 'APPROVED', filedById: Emp.user.id } });
    const bal = await call('GET', '/leave/balances', Emp.token);
    const b = (t: any, j = bal.json) => j.types.find((x: any) => x.leaveType.id === t.id);
    check('balances follow the service year from the hiring anniversary', bal.json.periodStart === '2026-01-15' && bal.json.periodEnd === '2027-01-14');
    check('entitlement from the category policy', b(casual).entitled === 3 && b(casual).available === 3);
    check('carry-forward capped at the maximum', b(annual).carried === 2 && b(annual).available === 7);
    check('unpaid has no balance', b(unpaid).available === null && b(unpaid).eligible);
    check('employee cannot read someone else\'s balance', (await call('GET', `/leave/balances?employeeId=${Emp2.id}`, Emp.token)).status === 404);
    check('supervisor can read a team member\'s balance', (await call('GET', `/leave/balances?employeeId=${Emp.id}`, Sup.token)).status === 200);

    // ---- filing
    const file = (t: string, body: object) => call('POST', '/leave/requests', t, body);
    const r1 = await file(Emp.token, { leaveTypeId: casual.id, startDate: '2026-12-01', endDate: '2026-12-04', reason: 'Family visit' });
    check('weekly off days are not counted', r1.status === 201 && r1.json.days === 3 && r1.json.status === 'PENDING');
    check('chain resolved: reporting superior, then the manager', r1.json.chain.map((s: any) => s.userId).join() === `${Sup.user.id},${Mgr.user.id}`);
    check('pending leave reserves the balance', (await file(Emp.token, { leaveTypeId: casual.id, startDate: '2026-12-07', reason: 'x' })).status === 400);
    check('overlapping request rejected', (await file(Emp.token, { leaveTypeId: annual.id, startDate: '2026-12-02', reason: 'x' })).status === 409);
    const h1 = await file(Emp.token, { leaveTypeId: annual.id, startDate: '2026-12-10', dayPart: 'FIRST_HALF', reason: 'Clinic' });
    check('half day = 0.5', h1.status === 201 && h1.json.days === 0.5);
    check('the other half of the same day is allowed', (await file(Emp.token, { leaveTypeId: annual.id, startDate: '2026-12-10', dayPart: 'SECOND_HALF', reason: 'Clinic' })).status === 201);
    check('half day spans one date only', (await file(Emp.token, { leaveTypeId: annual.id, startDate: '2026-12-21', endDate: '2026-12-22', dayPart: 'FIRST_HALF', reason: 'x' })).status === 400);
    check('only off days = rejected', (await file(Emp.token, { leaveTypeId: annual.id, startDate: '2026-12-04', endDate: '2026-12-05', reason: 'x' })).status === 400);
    holidayId = (await call('POST', '/holidays', hr, { name: `${tag} Holiday`, startDate: '2026-12-16' })).json.id;
    const r2 = await file(Emp.token, { leaveTypeId: annual.id, startDate: '2026-12-15', endDate: '2026-12-17', reason: 'Trip' });
    check('holidays are not counted', r2.status === 201 && r2.json.days === 2);
    check('a category without the leave type cannot take it', (await file(Emp2.token, { leaveTypeId: casual.id, startDate: '2026-12-01', reason: 'x' })).status === 400);
    check('unpaid leave needs no balance', (await file(Emp2.token, { leaveTypeId: unpaid.id, startDate: '2026-12-01', endDate: '2026-12-03', reason: 'Exam' })).status === 201);
    check('a reason is required', (await file(Emp.token, { leaveTypeId: unpaid.id, startDate: '2027-02-01', reason: ' ' })).status === 400);

    // ---- on behalf
    const ob = await file(Sup.token, { employeeId: Emp2.id, leaveTypeId: unpaid.id, startDate: '2026-12-08', reason: 'Called in sick' });
    check('supervisor files leave on behalf of a team member', ob.status === 201 && ob.json.actions[0].action === 'FILED_ON_BEHALF' && ob.json.filedBy === `${tag} Supervisor`);
    check('supervisor cannot file for a manager', (await file(Sup.token, { employeeId: Mgr.id, leaveTypeId: unpaid.id, startDate: '2026-12-08', reason: 'x' })).status === 404);
    check('manager cannot file outside their department', (await file(manager002, { employeeId: Emp.id, leaveTypeId: unpaid.id, startDate: '2026-12-09', reason: 'x' })).status === 404);
    check('employee cannot file for others', (await file(Emp2.token, { employeeId: Emp.id, leaveTypeId: unpaid.id, startDate: '2026-12-09', reason: 'x' })).status === 404);
    check('HR files on behalf of anyone', (await file(hr, { employeeId: Emp3.id, leaveTypeId: unpaid.id, startDate: '2026-12-09', reason: 'HR entry' })).status === 201);

    // ---- approvals
    const approvals = async (t: string) => (await call('GET', '/leave/requests?scope=approvals', t)).json.map((r: any) => r.id);
    check('first tier sees the request to approve', (await approvals(Sup.token)).includes(r1.json.id));
    check('second tier does not see it yet', !(await approvals(Mgr.token)).includes(r1.json.id));
    check('second tier cannot approve early', (await call('POST', `/leave/requests/${r1.json.id}/approve`, Mgr.token, {})).status === 403);
    check('another employee cannot approve', (await call('POST', `/leave/requests/${r1.json.id}/approve`, Emp2.token, {})).status === 403);
    const s1 = await call('POST', `/leave/requests/${r1.json.id}/approve`, Sup.token, { note: 'ok' });
    check('tier 1 approval moves it to tier 2', s1.json.status === 'PENDING' && s1.json.currentLevel === 2);
    check('now the manager sees it', (await approvals(Mgr.token)).includes(r1.json.id));
    check('final tier approval approves it', (await call('POST', `/leave/requests/${r1.json.id}/approve`, Mgr.token, {})).json.status === 'APPROVED');
    check('approved days counted as used', b(casual, (await call('GET', '/leave/balances', Emp.token)).json).used === 3);
    check('reject needs a reason', (await call('POST', `/leave/requests/${r2.json.id}/reject`, Sup.token, {})).status === 400);
    check('reject with a reason', (await call('POST', `/leave/requests/${r2.json.id}/reject`, Sup.token, { note: 'Short staffed' })).json.status === 'REJECTED');
    check('cannot approve your own leave, even as an approver', (await call('POST', `/leave/requests/${(await file(Sup.token, { leaveTypeId: unpaid.id, startDate: '2026-12-21', reason: 'x' })).json.id}/approve`, Sup.token, {})).status === 403);
    const e3 = (await call('GET', '/leave/requests?scope=team', hr)).json.find((r: any) => r.employeeId === Emp3.id);
    check('no department chain = HR/Admin decide', e3.chain[0].userId === null && e3.chain[0].name === 'HR / Admin');
    // a double click (two approvals at the same moment) is applied once
    const twice = await Promise.all([1, 2, 3].map(() => call('POST', `/leave/requests/${e3.id}/approve`, hr, {})));
    check('HR can decide at any tier', twice.some((x) => x.json.status === 'APPROVED'));
    const approvedActions = await p.leaveAction.count({ where: { requestId: e3.id, action: 'APPROVED' } });
    check('approving the same request at once is applied only once', approvedActions === 1 && twice.filter((x) => x.status === 201).length === 1);
    check('employee sees only their own requests', (await call('GET', '/leave/requests?scope=team', Emp.token)).json.every((r: any) => r.employeeId === Emp.id));

    // ---- cancellation
    check('withdraw a pending request', (await call('POST', `/leave/requests/${h1.json.id}/request-cancel`, Emp.token, {})).json.status === 'CANCELLED');
    check('cancelling approved leave needs a reason', (await call('POST', `/leave/requests/${r1.json.id}/request-cancel`, Emp.token, {})).status === 400);
    const rc = await call('POST', `/leave/requests/${r1.json.id}/request-cancel`, Emp.token, { note: 'Plans changed' });
    check('cancellation asked: leave stays approved until decided', rc.json.status === 'APPROVED' && rc.json.cancelRequested === true);
    check('cancellation shows in the approver queue', (await approvals(Sup.token)).includes(r1.json.id));
    check('approver approves the cancellation', (await call('POST', `/leave/requests/${r1.json.id}/approve`, Sup.token, {})).json.status === 'CANCELLED');
    check('balance given back', b(casual, (await call('GET', '/leave/balances', Emp.token)).json).used === 0);
    check('HR direct cancel of approved leave needs a reason', (await call('POST', `/leave/requests/${e3.id}/cancel`, hr, {})).status === 400);
    check('HR cancels approved leave directly', (await call('POST', `/leave/requests/${e3.id}/cancel`, hr, { note: 'Entered by mistake' })).json.status === 'CANCELLED');
    check('employee cannot cancel directly', (await call('POST', `/leave/requests/${ob.json.id}/cancel`, Emp2.token, { note: 'x' })).status === 403);
    check('manager cancels in their department', (await call('POST', `/leave/requests/${ob.json.id}/cancel`, Mgr.token, {})).json.status === 'CANCELLED');

    // ---- compensatory and maternity
    await p.devicePunch.createMany({ data: [at('2026-11-13T09:00'), at('2026-11-13T14:00')].map((t) => ({ deviceUserId: Emp.deviceUserId, userId: Emp.user.id, punchTime: t })) });
    await call('POST', '/attendance/recalculate', hr, { from: '2026-11-12', to: '2026-11-13', employeeId: Emp.id });
    check('compensatory needs the overtime day', (await file(Emp.token, { leaveTypeId: comp.id, startDate: '2026-12-22', reason: 'x' })).status === 400);
    check('compensatory needs real overtime on that day', (await file(Emp.token, { leaveTypeId: comp.id, startDate: '2026-12-22', overtimeDate: '2026-11-12', reason: 'x' })).status === 400);
    check('compensatory against holiday duty', (await file(Emp.token, { leaveTypeId: comp.id, startDate: '2026-12-22', overtimeDate: '2026-11-13', reason: 'Worked Friday' })).status === 201);
    check('an overtime day can be claimed once', (await file(Emp.token, { leaveTypeId: comp.id, startDate: '2026-12-23', overtimeDate: '2026-11-13', reason: 'x' })).status === 409);
    check('maternity needs 2 years of service', (await file(Emp2.token, { leaveTypeId: mat.id, startDate: '2027-01-04', endDate: '2027-02-04', reason: 'x' })).status === 400);
    check('maternity at most 112 days', (await file(Emp.token, { leaveTypeId: mat.id, startDate: '2027-01-04', endDate: '2027-04-30', reason: 'x' })).status === 400);
    const m = await file(Emp.token, { leaveTypeId: mat.id, startDate: '2027-01-04', endDate: '2027-04-25', reason: 'Maternity' });
    check('maternity counts calendar days', m.status === 201 && m.json.days === 112);

    // ---- attendance
    const past = await file(Emp.token, { leaveTypeId: annual.id, startDate: '2026-11-17', reason: 'Sick child' });
    await call('POST', `/leave/requests/${past.json.id}/approve`, Sup.token, {});
    await call('POST', `/leave/requests/${past.json.id}/approve`, Mgr.token, {});
    await wait(1500);
    check('approved leave shows as On leave in attendance', (await call('GET', `/attendance/day/${Emp.id}?date=2026-11-17`, hr)).json.record?.status === 'ON_LEAVE');
    check('on-leave list for a day', (await call('GET', '/leave/on-leave?date=2026-11-17', hr)).json.some((r: any) => r.id === past.json.id));
    await call('POST', `/leave/requests/${past.json.id}/cancel`, hr, { note: 'Came to work' });
    await wait(1500);
    check('cancelled leave is taken off attendance', (await call('GET', `/attendance/day/${Emp.id}?date=2026-11-17`, hr)).json.record?.status === 'ABSENT');

    const actions = (await p.auditLog.findMany({ where: { entity: { in: ['Leave', 'LeaveType', 'LeavePolicy', 'Department'] }, createdAt: { gte: new Date(Date.now() - 600_000) } }, select: { action: true } })).map((a) => a.action);
    check('audit log has leave actions',
      ['LEAVE_TYPE_CREATED', 'LEAVE_POLICY_UPDATED', 'LEAVE_WORKFLOW_UPDATED', 'LEAVE_REQUESTED', 'LEAVE_REQUESTED_ON_BEHALF', 'LEAVE_TIER_APPROVED', 'LEAVE_APPROVED', 'LEAVE_REJECTED', 'LEAVE_WITHDRAWN', 'LEAVE_CANCEL_REQUESTED', 'LEAVE_CANCELLED'].every((a) => actions.includes(a)));
  } finally {
    await wait(300);
    await p.company.update({ where: { id: 1 }, data: { timeZone: company?.timeZone ?? null } });
    await p.devicePunch.deleteMany({ where: { userId: { in: users } } });
    await p.employee.deleteMany({ where: { userId: { in: users } } });
    await p.user.deleteMany({ where: { id: { in: users } } });
    await p.leaveType.deleteMany({ where: { id: { in: typeIds } } });
    if (shiftId) await p.shift.deleteMany({ where: { id: shiftId } });
    if (deptId) await p.department.deleteMany({ where: { id: deptId } });
    if (holidayId) await p.holiday.deleteMany({ where: { id: holidayId } });
    await p.$disconnect();
    await app.close();
  }
  console.log(`\n${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
