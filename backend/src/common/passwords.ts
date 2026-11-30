import * as bcrypt from 'bcryptjs';
import { randomInt } from 'crypto';

/** Readable temporary password, e.g. Hrm-4827-kqxt. The user must change it at first sign-in. */
export function temporaryPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  let s = '';
  for (let i = 0; i < 4; i++) s += letters[randomInt(letters.length)];
  return `Hrm-${randomInt(1000, 10000)}-${s}`;
}

/**
 * Login data for a newly created employee account: the first password is the
 * Employee ID (stored hashed) and must be replaced at first sign-in. Used by
 * every path that creates employees (Add employee, Import from device).
 */
export async function initialLogin(employeeId: string) {
  return { passwordHash: await bcrypt.hash(employeeId, 10), mustChangePassword: true };
}
