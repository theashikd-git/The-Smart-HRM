import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';

// Dashboard checks: who may open which dashboard, and that Manager/Supervisor figures stay inside their department. Cleans up after itself.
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
  const tag = `D${Date.now().toString(36)}`;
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

    // ---- access
    for (const [who, t] of [["HR", hr], ["Director", director]] as const) {
      check(`${who} opens overview and analytics`, (await call('GET', '/dashboard/overview', t)).status === 200 && (await call('GET', '/dashboard/analytics', t)).status === 200);
    }
    check('Manager opens overview', (await call('GET', '/dashboard/overview', Mgr.token)).status === 200);
    check('Manager cannot open hospital analytics', (await call('GET', '/dashboard/analytics', Mgr.token)).status === 403);
    check('Supervisor cannot open hospital analytics', (await call('GET', '/dashboard/analytics', Sup.token)).status === 403);
    check('Employee cannot open overview', (await call('GET', '/dashboard/overview', Nurse.token)).status === 403);
    check('Employee cannot open analytics', (await call('GET', '/dashboard/analytics', Nurse.token)).status === 403);
    check('signed-out callers are refused', (await call('GET', '/dashboard/me')).status === 401);

    // ---- scope
    const hosp = (await call('GET', '/dashboard/overview', hr)).json;
    check('HR overview is hospital-wide with devices and activity', hosp.scope === 'hospital' && Array.isArray(hosp.devices) && Array.isArray(hosp.recentActivity) && hosp.team === null);
    check('HR overview has a 7-day trend', hosp.trend.length === 7 && hosp.trend[6].date === hosp.today);
    check('HR overview counts both test departments', [ward, lab].every((id) => hosp.departments.some((d: any) => d.id === id)));
    const dir = (await call('GET', '/dashboard/overview', director)).json;
    check('Director sees devices but not the audit activity', Array.isArray(dir.devices) && dir.recentActivity === null);

    const mgr = (await call('GET', '/dashboard/overview', Mgr.token)).json;
    const mgrNames: string[] = mgr.team.map((x: any) => x.name);
    check('Manager overview is the team only', mgr.scope === 'team' && mgr.devices === null && mgr.recentActivity === null);
    check('Manager team has the ward and not the lab', mgrNames.includes(`${tag} Nurse`) && mgrNames.includes(`${tag} Supervisor`) && !mgrNames.includes(`${tag} Tech`));
    check('Manager departments list only the ward', mgr.departments.length === 1 && mgr.departments[0].id === ward);
    const sup = (await call('GET', '/dashboard/overview', Sup.token)).json;
    check('Supervisor team does not include the Manager', !sup.team.some((x: any) => x.name === `${tag} Manager`) && sup.team.some((x: any) => x.name === `${tag} Nurse`));

    // ---- analytics shape
    const a = (await call('GET', '/dashboard/analytics', director)).json;
    check('analytics has 12 months of growth', a.growth.length === 12 && a.growth[11].month === a.today.slice(0, 7));
    check('analytics headcount includes the new hires this month or earlier', a.growth[11].headcount >= 4);
    check('analytics has designation, leave and coverage breakdowns', Array.isArray(a.byDesignation) && Array.isArray(a.leaveByDepartment) && Array.isArray(a.coverage.shifts) && a.monthly.length === 6);

    // ---- my dashboard
    const me = (await call('GET', '/dashboard/me', Nurse.token)).json;
    check('Employee sees own profile and week', me.profile?.name === `${tag} Nurse` && me.week.length === 7 && Array.isArray(me.balances));
    const meHr = (await call('GET', '/dashboard/me', hr)).json;
    check('HR email account has no personal profile', meHr.profile === null && Array.isArray(meHr.upcomingHolidays));
    void Tech;
  } finally {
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
