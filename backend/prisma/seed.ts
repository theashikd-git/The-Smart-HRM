import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// Demo accounts for development and the e2e tests only. They are created only
// when asked for (SEED_DEMO=1); turn them off with `npm run demo:remove`.
export const DEMO_PASSWORD = 'Password@123';

const demoUsers: {
  name: string;
  role: Role;
  email?: string;
  employeeId?: string;
}[] = [
  { name: 'Demo Admin', role: Role.ADMIN, email: 'admin@hrm.local' },
  { name: 'Demo HR', role: Role.HR, email: 'hr@hrm.local' },
  { name: 'Demo Director', role: Role.DIRECTOR, employeeId: '001' },
  { name: 'Demo Manager', role: Role.MANAGER, employeeId: '002' },
  { name: 'Demo Supervisor', role: Role.SUPERVISOR, employeeId: '003' },
  { name: 'Demo Employee', role: Role.EMPLOYEE, employeeId: '004' },
];

async function main() {
  if (process.env.SEED_DEMO !== '1') {
    console.log('No demo users created. Run with SEED_DEMO=1 to add them (development and e2e tests only).');
    return;
  }
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const u of demoUsers) {
    const where = u.email ? { email: u.email } : { employeeId: u.employeeId! };
    const user = await prisma.user.upsert({
      where,
      update: {},
      create: { ...u, passwordHash },
    });
    // Employee ID logins also get an employee profile (never overwritten).
    if (user.employeeId) {
      const has = await prisma.employee.findFirst({ where: { OR: [{ userId: user.id }, { deviceUserId: user.employeeId }] } });
      if (!has) {
        await prisma.employee.create({ data: { userId: user.id, deviceUserId: user.employeeId, hiredDate: new Date(new Date().toISOString().slice(0, 10)) } });
      }
    }
  }
  console.log(`Seeded ${demoUsers.length} demo users (password: ${DEMO_PASSWORD})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
