import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';

// Reports & Activity Log checks: who may open which report, totals, department scope, and the audit log viewer. Cleans up after itself.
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

  try {
    const hr = await tok('admin', 'hr@hrm.local');
    const director = await tok('employee', '001');
    const mkDept = async (name: string) => { const id = (await call('POST', '/departments', hr, { name: `${tag} ${name}` })).json.id; deptIds.push(id); return id; };
    const ward = await mkDept('Ward');
    const lab = await mkDept('Lab');
    const shift = (await call('POST', '/shifts', hr, { name: `${tag} Day`, type: 'FIXED', startTime: '08:00', endTime: '16:00', weeklyOffDays: [5] })).json.id;
    shiftIds.push(shift);
    const mk = async (name: string, extra: object) => {
      const r = await call('POST', '/employees', hr, { name: `${tag} ${name}`, shiftId: shift, hiredDate: '2024-01-01', ...extra });
      users.push(r.json.employee.user.id);
      const pw = 'Dash@12345';
      const t1 = (await loginEmp(r.json.employee.employeeId, r.json.temporaryPassword)).json.accessToken;
      await call('POST', '/auth/change-password', t1, { currentPassword: r.json.temporaryPassword, newPassword: pw });
      return { ...r.json.employee, token: (await loginEmp(r.json.employee.employeeId, pw)).json.accessToken as string };
    };
    const Mgr = await mk('Manager', { role: 'MANAGER', departmentId: ward });
    const Sup = await mk('Supervisor', { role: 'SUPERVISOR', departmentId: ward });
    const Nurse = await mk('Nurse', { departmentId: ward });
    const Tech = await mk('Tech', { departmentId: lab });
    const admin = await tok('admin', 'admin@hrm.local');
    const range = 'from=2026-03-01&to=2026-03-31';

    // attendance rows written straight to the table, so totals are exact
    const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
    await p.attendance.createMany({ data: [
      { employeeId: Nurse.id, date: day('2026-03-02'), status: 'PRESENT', workMinutes: 480 },
      { employeeId: Nurse.id, date: day('2026-03-03'), status: 'LATE', workMinutes: 450, lateMinutes: 30 },
      { employeeId: Nurse.id, date: day('2026-03-04'), status: 'ABSENT' },
      { employeeId: Nurse.id, date: day('2026-03-05'), status: 'PRESENT', workMinutes: 540, overtimeMinutes: 60, missingPunch: true },
      { employeeId: Tech.id, date: day('2026-03-02'), status: 'PRESENT', workMinutes: 480 },
      { employeeId: Tech.id, date: day('2026-04-02'), status: 'ABSENT' },
    ] });

    // --- who may open reports
    check('HR can open the attendance report', (await call('GET', `/reports/attendance?${range}`, hr)).status === 200);
    check('Director can open reports (read-only oversight)', (await call('GET', `/reports/leave?${range}`, director)).status === 200);
    check('Manager cannot open reports by default', (await call('GET', `/reports/attendance?${range}`, Mgr.token)).status === 403);
    check('Employee cannot open reports', (await call('GET', `/reports/employees`, Nurse.token)).status === 403);
    check('Reports need dates', (await call('GET', `/reports/attendance`, hr)).status === 400);
    check('Reports reject a start after the end', (await call('GET', '/reports/attendance?from=2026-04-01&to=2026-03-01', hr)).status === 400);
    check('Reports reject more than a year', (await call('GET', '/reports/attendance?from=2025-01-01&to=2026-03-01', hr)).status === 400);

    // --- attendance totals
    const att = (await call('GET', `/reports/attendance?${range}&departmentId=${ward}`, hr)).json;
    const n1 = att.rows.find((r: any) => r.employee.id === Nurse.id);
    check('attendance report lists the department only', att.rows.every((r: any) => r.employee.department?.id === ward) && att.rows.length === 3);
    check('attendance totals per employee are right', n1.present === 3 && n1.late === 1 && n1.absent === 1 && n1.workMinutes === 1470 && n1.lateMinutes === 30 && n1.overtimeMinutes === 60 && n1.missingPunch === 1);
    check('attendance report has letterhead and grand totals', !!att.letterhead?.name && att.totals.present === 3 && att.days === 31);
    const lab1 = (await call('GET', `/reports/attendance?${range}&departmentId=${lab}`, hr)).json;
    check('days outside the period are left out', lab1.rows[0].absent === 0 && lab1.rows[0].present === 1);

    // --- leave report
    const types = (await call('GET', '/leave/types', hr)).json;
    const casual = types.find((t: any) => t.name === 'Casual') ?? types[0];
    await p.leaveRequest.create({ data: { employeeId: Nurse.id, leaveTypeId: casual.id, startDate: day('2026-03-10'), endDate: day('2026-03-11'), days: 2, reason: 'r', status: 'APPROVED', filedById: Nurse.userId } });
    await p.leaveRequest.create({ data: { employeeId: Tech.id, leaveTypeId: casual.id, startDate: day('2026-03-30'), endDate: day('2026-04-02'), days: 3, reason: 'r', status: 'PENDING', filedById: Tech.userId } });
    await p.leaveRequest.create({ data: { employeeId: Tech.id, leaveTypeId: casual.id, startDate: day('2026-05-01'), endDate: day('2026-05-01'), days: 1, reason: 'r', status: 'APPROVED', filedById: Tech.userId } });
    const lv = (await call('GET', `/reports/leave?${range}&q=${tag}`, hr)).json;
    const cs = lv.summary.find((s: any) => s.leaveType === casual.name);
    check('leave report lists requests that touch the period', lv.rows.length === 2);
    check('leave summary counts approved and pending days per type', cs.approvedDays === 2 && cs.pendingDays === 3 && cs.employees === 2);
    check('leave report filters by status', (await call('GET', `/reports/leave?${range}&q=${tag}&status=APPROVED`, hr)).json.rows.length === 1);

    // --- employees report
    const emp = (await call('GET', `/reports/employees?q=${tag}`, hr)).json;
    check('employees report lists everyone matching', emp.rows.length === 4 && emp.summary.find((s: any) => s.department === `${tag} Ward`).active === 3);
    check('employees report has no salary or private fields', emp.rows.every((r: any) => !('salary' in r) && !('nationalId' in r)));
    const joined = (await call('GET', `/reports/employees?q=${tag}&from=2024-01-01&to=2024-12-31`, hr)).json;
    check('employees report counts joiners in the period', joined.summary.reduce((n: number, s: any) => n + s.joined, 0) === 4);
    // someone who left in the period is counted even while the list shows active staff only
    const techBefore = await p.employee.findUniqueOrThrow({ where: { id: Tech.id }, select: { status: true, resignedDate: true } });
    await p.employee.update({ where: { id: Tech.id }, data: { status: 'RESIGNED', resignedDate: new Date('2024-06-01T00:00:00Z') } });
    try {
      const left = (await call('GET', `/reports/employees?q=${tag}&from=2024-01-01&to=2024-12-31&status=ACTIVE`, hr)).json;
      check('employees report counts leavers while listing active staff', left.rows.length === 3 && left.summary.reduce((n: number, s: any) => n + s.left, 0) === 1);
    } finally {
      await p.employee.update({ where: { id: Tech.id }, data: techBefore });
    }
    check('report dates must be YYYY-MM-DD', (await call('GET', `/reports/attendance?from=2024-01&to=2024-12-31`, hr)).status === 400);

    // --- Manager given reports.view sees only their department
    check('Admin gives Manager reports.view', (await call('PUT', '/permissions', admin, { changes: [{ role: 'MANAGER', permission: 'reports.view', allowed: true }] })).status < 300);
    const mg = await call('GET', `/reports/attendance?${range}&q=${tag}`, Mgr.token);
    check('Manager with reports.view sees their department only', mg.status === 200 && mg.json.rows.length === 3 && !mg.json.rows.some((r: any) => r.employee.id === Tech.id));
    const mgLab = await call('GET', `/reports/attendance?${range}&departmentId=${lab}`, Mgr.token);
    check('Manager cannot read another department by filter', mgLab.status === 200 && mgLab.json.rows.length === 0);

    // --- audit log
    check('HR cannot open the audit log by default', (await call('GET', '/audit', hr)).status === 403);
    const al = await call('GET', `/audit?q=${encodeURIComponent(tag)}&pageSize=10`, admin);
    check('Admin can open the audit log', al.status === 200 && typeof al.json.total === 'number' && al.json.rows.length <= 10);
    const acts = (await call('GET', '/audit/actions', admin)).json;
    check('audit actions list for the filter', Array.isArray(acts) && acts.length > 0);
    const one = acts[0].action;
    const byAct = (await call('GET', `/audit?action=${encodeURIComponent(one)}&pageSize=200`, admin)).json;
    check('audit log filters by action', byAct.rows.every((r: any) => r.action === one));
    const today = new Date().toISOString().slice(0, 10);
    const old = (await call('GET', '/audit?from=2000-01-01&to=2000-01-02', admin)).json;
    check('audit log filters by date', old.total === 0 && (await call('GET', `/audit?from=${today}&to=2000-01-01`, admin)).status === 400);
  } finally {
    await p.rolePermission.deleteMany({ where: { role: 'MANAGER', permission: 'reports.view' } }).catch(() => undefined);
    const emps = await p.employee.findMany({ where: { userId: { in: users } }, select: { id: true } });
    await p.leaveRequest.deleteMany({ where: { employeeId: { in: emps.map((e) => e.id) } } });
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
