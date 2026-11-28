export type HolidayType = 'GOVERNMENT' | 'COMPANY';
export interface Holiday {
  id: number; name: string; type: HolidayType; startDate: string; endDate: string; description: string | null; days: number;
}
export const HOLIDAY_TYPE_LABEL: Record<HolidayType, string> = { GOVERNMENT: 'Government', COMPANY: 'Company' };

const fmt = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', ...opts });
/** "Sat, 28 Mar" or "Sat, 28 Mar – Wed, 1 Apr". */
export function holidayRange(h: Pick<Holiday, 'startDate' | 'endDate'>) {
  const o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
  return h.startDate === h.endDate ? fmt(h.startDate, o) : `${fmt(h.startDate, o)} – ${fmt(h.endDate, o)}`;
}
export const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
