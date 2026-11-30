import { randomInt } from 'crypto';

/** Readable temporary password, e.g. Hrm-4827-kqxt. The user must change it at first sign-in. */
export function temporaryPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  let s = '';
  for (let i = 0; i < 4; i++) s += letters[randomInt(letters.length)];
  return `Hrm-${randomInt(1000, 10000)}-${s}`;
}
