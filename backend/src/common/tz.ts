/**
 * Local-time helpers. Attendance dates and shift times are in the hospital's time zone:
 * Company.timeZone when set, otherwise the server's own zone.
 */
export const DAY_MS = 86_400_000;

export function resolveTz(tz?: string | null) {
  return tz || process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function parts(instant: Date, tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    fmtCache.set(tz, f);
  }
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(instant)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o;
}

/** Minutes the zone is ahead of UTC at that instant. */
function offsetMinutes(instant: Date, tz: string) {
  const p = parts(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/** The instant of a local date and HH:mm in the zone. */
export function zonedTime(ymd: string, hhmm: string, tz: string): Date {
  const guess = Date.parse(`${ymd}T${hhmm}:00Z`);
  const off = offsetMinutes(new Date(guess), tz);
  let t = guess - off * 60_000;
  const off2 = offsetMinutes(new Date(t), tz);
  if (off2 !== off) t = guess - off2 * 60_000;
  return new Date(t);
}

/** Local calendar date 'YYYY-MM-DD' of an instant. */
export function localYmd(instant: Date, tz: string) {
  const p = parts(instant, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Local 'HH:mm' of an instant. */
export function localHm(instant: Date, tz: string) {
  const p = parts(instant, tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export const ymdToDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
export const dateToYmd = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (ymd: string, n: number) => dateToYmd(new Date(ymdToDate(ymd).getTime() + n * DAY_MS));
export const weekday = (ymd: string) => ymdToDate(ymd).getUTCDay();
export const daysBetween = (from: string, to: string) => Math.round((ymdToDate(to).getTime() - ymdToDate(from).getTime()) / DAY_MS);
export function* eachDay(from: string, to: string) {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}
