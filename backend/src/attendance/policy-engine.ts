import { AttendancePolicy, PolicyKind, ResetMode, WindowUnit } from '@prisma/client';
import { daysBetween } from '../common/tz';

/**
 * Pure grace/late policy rules (plan 3.7). No database access.
 *
 * - Grace rule: in each window, the first `freeCount` grace arrivals are free; after that every
 *   `perAbsent` grace arrivals make one policy absent day.
 * - Late rule: every `perAbsent` late days make one policy absent day.
 * - Leftover arrivals carry over between windows until the counters reset
 *   (each window, every N days from the effective date, or never).
 * - The absent day is dated on the last arrival of its group and lists the arrivals that caused it.
 */

export type PolicyRule = Pick<
  AttendancePolicy,
  'id' | 'kind' | 'isActive' | 'effectiveFrom' | 'effectiveTo' | 'windowUnit' | 'windowLength' | 'freeCount' | 'perAbsent' | 'resetMode' | 'resetDays'
  | 'appliesToAll' | 'departmentIds' | 'designationIds' | 'employeeIds' | 'exceptEmployeeIds' | 'createdAt'
>;

export interface Person { id: number; departmentId: number | null; designationId: number | null }

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** How specific a policy is for a person: 4 employee, 3 designation, 2 department, 1 everyone, 0 not covered. */
export function coverage(p: PolicyRule, e: Person) {
  if (p.exceptEmployeeIds.includes(e.id)) return 0;
  if (p.employeeIds.includes(e.id)) return 4;
  if (e.designationId && p.designationIds.includes(e.designationId)) return 3;
  if (e.departmentId && p.departmentIds.includes(e.departmentId)) return 2;
  return p.appliesToAll ? 1 : 0;
}

/** The policy of one kind that applies to a person on a date: the most specific, then the newest. */
export function pickPolicy(policies: PolicyRule[], kind: PolicyKind, e: Person, date: string) {
  let best: PolicyRule | null = null;
  let bestScore = 0;
  for (const p of policies) {
    if (p.kind !== kind || !p.isActive) continue;
    if (ymd(p.effectiveFrom) > date || (p.effectiveTo && ymd(p.effectiveTo) < date)) continue;
    const s = coverage(p, e);
    if (s > bestScore || (s === bestScore && s > 0 && best && p.createdAt > best.createdAt)) {
      best = p;
      bestScore = s;
    }
  }
  return best;
}

function monthIndex(d: string) {
  return Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
}

export function windowKey(p: Pick<PolicyRule, 'windowUnit' | 'windowLength' | 'effectiveFrom'>, date: string) {
  const start = ymd(p.effectiveFrom);
  const len = Math.max(1, p.windowLength);
  if (p.windowUnit === WindowUnit.MONTHS) return Math.floor((monthIndex(date) - monthIndex(start)) / len);
  const days = p.windowUnit === WindowUnit.WEEKS ? 7 * len : len;
  return Math.floor(daysBetween(start, date) / days);
}

export function resetKey(p: Pick<PolicyRule, 'resetMode' | 'resetDays' | 'windowUnit' | 'windowLength' | 'effectiveFrom'>, date: string) {
  if (p.resetMode === ResetMode.NEVER) return 0;
  if (p.resetMode === ResetMode.EVERY_N_DAYS) return Math.floor(daysBetween(ymd(p.effectiveFrom), date) / Math.max(1, p.resetDays ?? 30));
  return windowKey(p, date);
}

export interface AbsenceResult { date: string; arrivals: string[] }

/** Turns one person's counted arrivals (dates, any order) under one policy into policy absent days. */
export function countArrivals(p: PolicyRule, arrivals: string[]): AbsenceResult[] {
  const out: AbsenceResult[] = [];
  const per = Math.max(1, p.perAbsent);
  let group: string[] = [];
  let free = 0;
  let curReset: number | null = null;
  let curWindow: number | null = null;
  for (const d of [...arrivals].sort()) {
    const r = resetKey(p, d);
    const w = windowKey(p, d);
    if (r !== curReset) { group = []; curReset = r; }
    if (w !== curWindow) { free = 0; curWindow = w; }
    if (p.kind === PolicyKind.GRACE && free < p.freeCount) { free++; continue; }
    group.push(d);
    if (group.length === per) {
      out.push({ date: d, arrivals: group });
      group = [];
    }
  }
  return out;
}
