import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { strict as assert } from 'assert';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';

// Organization, Shifts and Employees checks. Cleans up everything it creates.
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
  const tag = `T${Date.now().toString(36)}`;
  const created = { users: [] as number[], depts: [] as number[], desigs: [] as number[], shifts: [] as number[] };

  try {
    const admin = await tok('admin', 'admin@hrm.local');
    const hr = await tok('admin', 'hr@hrm.local');
    const director = await tok('employee', '001');
    const employee = await tok('employee', '004');

    // ---- Organization
    check('company profile readable', (await call('GET', '/company', employee)).status === 200);
    check('HR cannot edit company profile (Admin only)', (await call('PUT', '/company', hr, { name: 'X' })).status === 403);
    const company = (await call('GET', '/company', admin)).json;
    check('Admin edits company profile', (await call('PUT', '/company', admin, { name: company.name, phone: '01700000000' })).json.phone === '01700000000');
    await call('PUT', '/company', admin, { phone: company.phone ?? '' });

    const nurse = await call('POST', '/designations', hr, { name: `${tag} Nurse` });
    const doctor = await call('POST', '/designations', hr, { name: `${tag} Doctor` });
    created.desigs.push(nurse.json.id, doctor.json.id);
    check('HR creates designations', nurse.status === 201 && doctor.status === 201);
    const er = await call('POST', '/departments', hr, { name: `${tag} Emergency`, code: `${tag}E`, designationIds: [nurse.json.id, doctor.json.id] });
    const opd = await call('POST', '/departments', hr, { name: `${tag} OPD`, designationIds: [doctor.json.id] });
    created.depts.push(er.json.id, opd.json.id);
    check('HR creates departments with designation lists', er.status === 201 && er.json.designations.length === 2);
    check('duplicate department name rejected', (await call('POST', '/departments', hr, { name: `${tag} Emergency` })).status === 409);
    check('employee cannot create departments', (await call('POST', '/departments', employee, { name: `${tag} X` })).status === 403);
    check('employee cannot list departments', (await call('GET', '/departments', employee)).status === 403);
    check('director can list departments', (await call('GET', '/departments', director)).status === 200);

    // ---- Shifts
    const day = await call('POST', '/shifts', hr, { name: `${tag} Day`, startTime: '08:00', endTime: '16:00', graceMinutes: 10, breakMinutes: 30, weeklyOffDays: [5] });
    const night = await call('POST', '/shifts', hr, { name: `${tag} Night`, startTime: '22:00', endTime: '06:00' });
    const flex = await call('POST', '/shifts', hr, { name: `${tag} Flex`, type: 'FLEXIBLE', requiredMinutes: 480 });
    created.shifts.push(day.json.id, night.json.id, flex.json.id);
    check('HR creates fixed, overnight and flexible shifts', day.status === 201 && night.status === 201 && flex.status === 201);
    const shifts = (await call('GET', '/shifts', hr)).json;
    check('work minutes computed (day 450, night 480)', shifts.find((s: any) => s.id === day.json.id).workMinutes === 450 && shifts.find((s: any) => s.id === night.json.id).overnight === true);
    check('fixed shift needs times', (await call('POST', '/shifts', hr, { name: `${tag} Bad` })).status === 400);
    check('flexible shift needs required minutes', (await call('POST', '/shifts', hr, { name: `${tag} Bad`, type: 'FLEXIBLE' })).status === 400);
    check('bad time format rejected', (await call('POST', '/shifts', hr, { name: `${tag} Bad`, startTime: '8am', endTime: '16:00' })).status === 400);
    const typeChange = await call('PATCH', `/shifts/${flex.json.id}`, hr, { type: 'FIXED', startTime: '09:00', endTime: '17:00' });
    check('shift type change works', typeChange.status === 200 && typeChange.json.type === 'FIXED' && typeChange.json.requiredMinutes === null);

    // ---- Employees
    const next = (await call('GET', '/employees/next-id', hr)).json.employeeId;
    check('next Employee ID is numeric and 3+ digits', /^\d{3,}$/.test(next));
    const bad = await call('POST', '/employees', hr, { name: 'X', employeeId: 'EMP9', hiredDate: '2026-01-01' });
    check('non-numeric Employee ID rejected', bad.status === 400);
    const wrongDesig = await call('POST', '/employees', hr, { name: `${tag} A`, hiredDate: '2026-01-01', departmentId: opd.json.id, designationId: nurse.json.id });
    check('designation must belong to the department', wrongDesig.status === 400);

    const sup = await call('POST', '/employees', hr, {
      name: `${tag} Supervisor`, role: 'SUPERVISOR', hiredDate: '2025-05-01', departmentId: er.json.id, designationId: doctor.json.id, shiftId: day.json.id,
    });
    created.users.push(sup.json.employee.user.id);
    check('HR adds an employee with the next ID and a temporary password', sup.status === 201 && sup.json.employee.employeeId === next && !!sup.json.temporaryPassword);
    check('device user ID defaults to the Employee ID', sup.json.employee.deviceUserId === next);

    const mgr = await call('POST', '/employees', hr, { name: `${tag} Manager`, role: 'MANAGER', hiredDate: '2024-01-01', departmentId: er.json.id, designationId: doctor.json.id });
    created.users.push(mgr.json.employee.user.id);
    const staff = await call('POST', '/employees', hr, {
      name: `${tag} Staff`, hiredDate: '2026-02-01', departmentId: er.json.id, designationId: nurse.json.id, shiftId: night.json.id,
      reportsToId: sup.json.employee.id, gender: 'FEMALE', bloodGroup: 'O+', phone: '01711111111', salary: 25000.5, employmentType: 'FULL_TIME', leaveCategory: 'PROVISION', trialEndDate: '2026-08-01', policyExempt: true, policyExemptUntil: '2026-12-31', policyExemptReason: 'Night duty pilot', rfidCard: '12345',
    });
    created.users.push(staff.json.employee.user.id);
    check('employee with full profile created', staff.status === 201 && staff.json.employee.salary === 25000.5 && staff.json.employee.reportsTo.id === sup.json.employee.id);
    check('leave category, trial end and policy exemption stored', staff.json.employee.leaveCategory === 'PROVISION' && staff.json.employee.trialEndDate.startsWith('2026-08-01') && staff.json.employee.policyExemptUntil.startsWith('2026-12-31'));
    check('designation names unique ignoring case and spaces', (await call('POST', '/designations', hr, { name: `  ${tag.toLowerCase()}   nurse ` })).status === 409);
    const headSet = await call('PATCH', `/departments/${er.json.id}`, hr, { managerId: mgr.json.employee.id });
    check('department head can be set', headSet.status === 200 && headSet.json.manager.id === mgr.json.employee.id);
    const opdShift = await call('POST', '/shifts', hr, { name: `${tag} OPD only`, startTime: '09:00', endTime: '15:00', departmentId: opd.json.id });
    created.shifts.push(opdShift.json.id);
    check('a department shift cannot be given to another department', (await call('PATCH', `/employees/${staff.json.employee.id}`, hr, { shiftId: opdShift.json.id })).status === 400);
    check('flexible shift has no grace', (await call('POST', '/shifts', hr, { name: `${tag} Flex2`, type: 'FLEXIBLE', requiredMinutes: 360, graceMinutes: 15 })).json.graceMinutes === 0);
    created.shifts.push((await p.shift.findFirst({ where: { name: `${tag} Flex2` } }))!.id);
    check('duplicate Employee ID rejected', (await call('POST', '/employees', hr, { name: 'Dup', employeeId: next, hiredDate: '2026-01-01' })).status === 409);

    // first sign-in with the temporary password
    const first = await loginEmp(staff.json.employee.employeeId, staff.json.temporaryPassword);
    check('new employee signs in with the temporary password', first.status === 200 && first.json.user.mustChangePassword === true);
    const t = first.json.accessToken;
    check('other routes blocked until the password is changed', (await call('GET', '/employees/me', t)).status === 403);
    check('change password allowed with a temporary password', (await call('POST', '/auth/change-password', t, { currentPassword: staff.json.temporaryPassword, newPassword: 'Staff@12345' })).status === 200);
    const t2 = (await loginEmp(staff.json.employee.employeeId, 'Staff@12345')).json.accessToken;
    const me = await call('GET', '/employees/me', t2);
    check('employee sees own profile (incl. salary)', me.status === 200 && me.json.salary === 25000.5);
    check('plain employee cannot list employees', (await call('GET', '/employees', t2)).status === 403);

    // role scoping
    const supTok = (await (async () => {
      const r = await loginEmp(sup.json.employee.employeeId, sup.json.temporaryPassword);
      await call('POST', '/auth/change-password', r.json.accessToken, { currentPassword: sup.json.temporaryPassword, newPassword: 'Super@12345' });
      return loginEmp(sup.json.employee.employeeId, 'Super@12345');
    })()).json.accessToken;
    const supList = (await call('GET', '/employees', supTok)).json as any[];
    check('supervisor sees own department team', supList.some((e) => e.id === staff.json.employee.id));
    check('supervisor cannot see the Manager', !supList.some((e) => e.id === mgr.json.employee.id) && (await call('GET', `/employees/${mgr.json.employee.id}`, supTok)).status === 404);
    check('supervisor does not see others\' salary', supList.filter((e) => e.id !== sup.json.employee.id).every((e) => !('salary' in e)));
    check('supervisor cannot see other departments', supList.every((e) => e.department?.id === er.json.id));
    const dirList = (await call('GET', `/employees?departmentId=${er.json.id}`, director)).json as any[];
    check('director sees everyone, filter by department works', dirList.length === 3 && dirList.every((e) => !('salary' in e)));
    check('director cannot edit employees', (await call('PATCH', `/employees/${staff.json.employee.id}`, director, { phone: '1' })).status === 403);
    check('search by Employee ID works', (await call('GET', `/employees?search=${staff.json.employee.employeeId}`, hr)).json.length >= 1);

    // edit
    const moved = await call('PATCH', `/employees/${staff.json.employee.id}`, hr, { departmentId: opd.json.id });
    check('moving to a department without the designation rejected', moved.status === 400);
    const ed = await call('PATCH', `/employees/${staff.json.employee.id}`, hr, { phone: '01722222222', shiftId: day.json.id, deviceUserId: `9${next}` });
    check('HR edits phone, shift and device user ID', ed.status === 200 && ed.json.phone === '01722222222' && ed.json.shift.id === day.json.id && ed.json.deviceUserId === `9${next}`);
    check('shift in use cannot be deleted', (await call('DELETE', `/shifts/${day.json.id}`, hr)).status === 409);
    check('department in use cannot be deleted', (await call('DELETE', `/departments/${er.json.id}`, hr)).status === 409);
    check('unlinking a designation keeps people who have it', (await call('PATCH', `/departments/${er.json.id}`, hr, { designationIds: [doctor.json.id] })).status === 200 && (await call('GET', `/employees/${staff.json.employee.id}`, hr)).json.designation.id === nurse.json.id);

    // resign / reactivate / reset password
    check('resign works', (await call('POST', `/employees/${staff.json.employee.id}/resign`, hr, { resignedDate: '2026-11-30', reason: 'Moved city' })).status === 200);
    check('resigned employee cannot sign in', (await loginEmp(staff.json.employee.employeeId, 'Staff@12345')).status === 401);
    check('resigned list shows them', (await call('GET', '/employees?status=RESIGNED', hr)).json.some((e: any) => e.id === staff.json.employee.id));
    check('reactivate works', (await call('POST', `/employees/${staff.json.employee.id}/reactivate`, hr)).status === 200);
    const reset = await call('POST', `/employees/${staff.json.employee.id}/reset-password`, hr);
    check('reset password gives a temporary password', reset.status === 200 && (await loginEmp(staff.json.employee.employeeId, reset.json.temporaryPassword)).json.user?.mustChangePassword === true);

    const actions = (await p.auditLog.findMany({ where: { createdAt: { gte: new Date(Date.now() - 600_000) } }, select: { action: true } })).map((a) => a.action);
    check('audit log has org, shift and employee actions',
      ['DEPARTMENT_CREATED', 'DESIGNATION_CREATED', 'SHIFT_CREATED', 'SHIFT_TYPE_CHANGED', 'EMPLOYEE_CREATED', 'EMPLOYEE_UPDATED', 'EMPLOYEE_RESIGNED', 'PASSWORD_RESET', 'COMPANY_UPDATED'].every((a) => actions.includes(a)));
  } finally {
    // clean up test data
    await p.employee.deleteMany({ where: { userId: { in: created.users } } });
    await p.user.deleteMany({ where: { id: { in: created.users } } });
    await p.shift.deleteMany({ where: { id: { in: created.shifts } } });
    await p.department.deleteMany({ where: { id: { in: created.depts } } });
    await p.designation.deleteMany({ where: { id: { in: created.desigs } } });
    await p.shift.deleteMany({ where: { id: { in: created.shifts } } });
    await p.$disconnect();
    await app.close();
  }
  console.log(`\n${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
