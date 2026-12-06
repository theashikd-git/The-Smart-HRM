/**
 * Administrator access recovery, run on the server from `backend`:
 *
 *   npm run admin:access -- admin@hrm.local "Full Name"
 *
 * If the email belongs to an Administrator, it gets a new temporary password.
 * If no account has that email, a new Administrator account is created.
 * Either way the temporary password is printed once and must be changed at
 * the first sign-in (Administrator Login tab). The action is written to the
 * audit log. It refuses to touch an account that is not an Administrator.
 */
import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { temporaryPassword } from '../src/common/passwords';

async function main() {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  const name = (process.argv[3] ?? '').trim() || 'Administrator';
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
    console.error('Usage: npm run admin:access -- <email> ["Full Name"]');
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const temp = temporaryPassword();
    const login = { passwordHash: await bcrypt.hash(temp, 10), mustChangePassword: true, isActive: true };
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.role !== Role.ADMIN) {
      console.error(`${email} belongs to a ${existing.role} account; this script only handles Administrator accounts.`);
      process.exit(1);
    }
    const user = existing
      ? await prisma.user.update({ where: { id: existing.id }, data: login })
      : await prisma.user.create({ data: { name, email, role: Role.ADMIN, ...login } });
    await prisma.auditLog.create({
      data: {
        userId: null,
        action: existing ? 'PASSWORD_RESET' : 'USER_CREATED',
        entity: 'User',
        details: { id: user.id, email, role: 'ADMIN', via: 'admin:access script' },
      },
    });
    console.log(`${existing ? 'Temporary password set for' : 'Administrator created:'} ${email}`);
    console.log(`Temporary password: ${temp}`);
    console.log('Sign in on the Administrator Login tab; you must choose a new password first.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
