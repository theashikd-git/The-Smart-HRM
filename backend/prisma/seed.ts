import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// Demo accounts for testing only. Change or remove before real use.
export const DEMO_PASSWORD = 'Password@123';

const demoUsers: {
  name: string;
  role: Role;
  email?: string;
  employeeId?: string;
}[] = [
  { name: 'Demo Admin', role: Role.ADMIN, email: 'admin@hrm.local' },
  { name: 'Demo HR', role: Role.HR, email: 'hr@hrm.local' },
  { name: 'Demo Director', role: Role.DIRECTOR, employeeId: 'EMP001' },
  { name: 'Demo Manager', role: Role.MANAGER, employeeId: 'EMP002' },
  { name: 'Demo Supervisor', role: Role.SUPERVISOR, employeeId: 'EMP003' },
  { name: 'Demo Employee', role: Role.EMPLOYEE, employeeId: 'EMP004' },
];

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const u of demoUsers) {
    const where = u.email ? { email: u.email } : { employeeId: u.employeeId! };
    await prisma.user.upsert({
      where,
      update: {},
      create: { ...u, passwordHash },
    });
  }
  console.log(`Seeded ${demoUsers.length} demo users (password: ${DEMO_PASSWORD})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
