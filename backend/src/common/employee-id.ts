/** Employee IDs are numbers only, kept as text so leading zeros stay: 001, 002, ... */
export const EMPLOYEE_ID_PATTERN = /^\d{1,9}$/; // ZKTeco terminals store up to 9 characters
export const EMPLOYEE_ID_MESSAGE = 'Employee ID must be numbers only, e.g. 004';
export const EMPLOYEE_ID_MIN_DIGITS = 3;

/** Next free ID after the highest numeric one, padded to at least 3 digits. */
export function nextEmployeeId(existing: (string | null)[]): string {
  let max = 0;
  for (const id of existing) {
    if (id && EMPLOYEE_ID_PATTERN.test(id)) max = Math.max(max, Number(id));
  }
  return String(max + 1).padStart(EMPLOYEE_ID_MIN_DIGITS, '0');
}
