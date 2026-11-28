import { Transform } from 'class-transformer';

/** Trims strings; turns "" into undefined so optional fields can be left blank. */
export const Trim = () =>
  Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const v = value.trim();
    return v === '' ? undefined : v;
  });

/** Trims strings; "" becomes null so a PATCH can clear the field. */
/** Trims and collapses inner spaces: "Staff   Nurse " -> "Staff Nurse". */
export const CleanName = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value));

export const TrimOrNull = () =>
  Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const v = value.trim();
    return v === '' ? null : v;
  });

