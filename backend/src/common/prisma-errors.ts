import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Turns a unique-constraint error into a readable 409. */
export function uniqueConflict(e: unknown, labels: Record<string, string> = {}): unknown {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    const target = ([] as string[]).concat((e.meta?.target as string[] | string) ?? []);
    const field = target.map((t) => labels[t] ?? t).join(', ') || 'value';
    return new ConflictException(`This ${field} is already in use`);
  }
  return e;
}

/** Old/new values of the fields that changed, for the audit log. */
export function diff<T extends Record<string, any>>(before: T, after: T, keys: (keyof T)[]) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of keys) {
    const a = norm(before[k]);
    const b = norm(after[k]);
    if (JSON.stringify(a) !== JSON.stringify(b)) changes[k as string] = { from: a, to: b };
  }
  return changes;
}

function norm(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v && typeof v === 'object' && 'toFixed' in (v as any)) return String(v);
  return v ?? null;
}
