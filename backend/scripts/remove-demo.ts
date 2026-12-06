/**
 * Turn off the demo accounts created by the seed script, run from `backend`:
 *
 *   npm run demo:remove
 *
 * Accounts are turned off, not deleted, so their attendance and audit history
 * stay intact: the login is disabled and the four demo employee profiles are
 * marked resigned. The devices are not touched (device slot 1 can hold a real
 * device administrator). It refuses to run unless another active Administrator
 * exists, so you cannot lock yourself out. Each change is written to the audit log.
 */
import { PrismaClient, Role } from '@prisma/client';
import { DEMO_EMAILS, DEMO_EMPLOYEE_IDS } from '../prisma/seed-demo';

async function main() {
  const prisma = new PrismaClient();
  try {
    const demo = await prisma.user.findMany({
      where: { OR: [{ email: { in: [...DEMO_EMAILS] } }, { employeeId: { in: [...DEMO_EMPLOYEE_IDS] } }] },
      include: { employee: true },
    });
    const otherAdmins = await prisma.user.count({ where: { role: Role.ADMIN, isActive: true, id: { notIn: demo.map((d) => d.id) } } });
    if (otherAdmins === 0) {
      console.error('No other active Administrator exists. Create one first (npm run admin:access -- <email> "Full Name").');
      process.exit(1);
    }
    const today = new Date(new Date().toISOString().slice(0, 10));
    let changed = 0;
    for (const u of demo) {
      if (!u.isActive && (!u.employee || u.employee.status === 'RESIGNED')) continue;
      await prisma.$transaction([
        prisma.user.update({ where: { id: u.id }, data: { isActive: false } }),
        ...(u.employee && u.employee.status !== 'RESIGNED'
          ? [prisma.employee.update({ where: { id: u.employee.id }, data: { status: 'RESIGNED', resignedDate: today, resignReason: 'Demo account removed' } })]
          : []),
        prisma.auditLog.create({
          data: { userId: null, action: 'USER_UPDATED', entity: 'User', details: { id: u.id, changes: { isActive: { from: true, to: false } }, via: 'demo:remove script' } },
        }),
      ]);
      console.log(`Turned off ${u.name} (${u.email ?? u.employeeId}, ${u.role})`);
      changed++;
    }
    console.log(changed ? `${changed} demo account(s) turned off.` : 'Demo accounts were already turned off.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
