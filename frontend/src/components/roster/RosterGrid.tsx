'use client';
import { useEffect, useRef } from 'react';
import {
  ATT_DOT, cellKey, DOW, dutyMinutes, Edit, hours, OFF_CLS, RosterEmployee, RosterEntry, RosterShift, RosterView, shiftCode, shiftColor, shiftsFor, shiftTimes, weekday,
} from '@/lib/roster';

/** What a cell shows: the staged edit if any, else the saved row (a pending row shows what was asked for). */
export interface Cell {
  kind: 'shift' | 'off' | 'none';
  shiftId: number | null;
  entry?: RosterEntry;
  staged?: Edit;
}

export function cellOf(entries: Map<string, RosterEntry>, edits: Map<string, Edit>, employeeId: number, date: string): Cell {
  const key = cellKey(employeeId, date);
  const entry = entries.get(key);
  const staged = edits.get(key);
  if (staged) {
    if (staged.action === 'CLEAR') return { kind: 'none', shiftId: null, entry, staged };
    if (staged.action === 'OFF') return { kind: 'off', shiftId: null, entry, staged };
    return { kind: 'shift', shiftId: staged.shiftId ?? null, entry, staged };
  }
  if (!entry) return { kind: 'none', shiftId: null };
  return entry.isOff ? { kind: 'off', shiftId: null, entry } : { kind: 'shift', shiftId: entry.shiftId, entry };
}

export function RosterGrid({ view, days, entries, edits, coverageDate, onCoverageDate, onCell, onRandomOff, canEdit }: {
  view: RosterView; days: string[]; entries: Map<string, RosterEntry>; edits: Map<string, Edit>;
  coverageDate: string; onCoverageDate: (d: string) => void;
  onCell: (e: RosterEmployee, date: string, rect: DOMRect) => void; onRandomOff: (e: RosterEmployee) => void; canEdit: boolean;
}) {
  const holidays = new Map(view.holidays.map((h) => [h.date, h.name]));
  const attendance = new Map(view.attendance.map((a) => [cellKey(a.employeeId, a.date), a.status]));
  const leave = new Map(view.leave.map((l) => [cellKey(l.employeeId, l.date), l]));
  const shiftById = new Map(view.shifts.map((s) => [s.id, s]));
  const narrow = days.length > 14;
  const scroller = useRef<HTMLDivElement>(null);

  // month view: start scrolled to today
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>('[data-today="1"]');
    if (el && scroller.current) scroller.current.scrollLeft = Math.max(0, el.offsetLeft - 260);
  }, [view.from, view.to]);

  return (
    <div ref={scroller} className="overflow-x-auto rounded-md border">
      <table className="border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-xs text-slate-500">
            <th className="sticky left-0 z-20 min-w-[150px] border-b sm:min-w-[220px] bg-slate-50 px-3 py-2 text-left font-medium">Employee</th>
            {days.map((d) => {
              const today = d === view.today;
              const hol = holidays.get(d);
              return (
                <th key={d} data-today={today ? '1' : undefined} className={`border-b border-l px-0 py-0 font-medium ${hol ? 'bg-rose-50' : 'bg-slate-50'}`}>
                  <button
                    type="button" onClick={() => onCoverageDate(d)} title={`${hol ? `${hol} · ` : ''}Show coverage for this day`}
                    className={`flex w-full flex-col items-center px-1 py-1.5 ${narrow ? 'min-w-[40px]' : 'min-w-[96px]'} ${coverageDate === d ? 'bg-brand-50 text-brand-800' : ''}`}
                  >
                    <span className={today ? 'font-semibold text-brand-700' : ''}>{DOW[weekday(d)].slice(0, narrow ? 2 : 3)}</span>
                    <span className={`text-[13px] ${today ? 'rounded-full bg-brand-600 px-1.5 text-white' : 'text-slate-700'}`}>{Number(d.slice(8))}</span>
                  </button>
                </th>
              );
            })}
            <th className="z-20 min-w-[200px] sm:sticky sm:right-0 border-b border-l bg-slate-50 px-3 py-2 text-left font-medium shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.15)]">Shift summary</th>
          </tr>
        </thead>
        <tbody>
          {view.employees.map((e) => {
            const allowed = shiftsFor(view.shifts, e);
            const cells = days.map((d) => ({ d, c: cellOf(entries, edits, e.id, d) }));
            return (
              <tr key={e.id} className="group">
                <td className="sticky left-0 z-10 border-b bg-white px-3 py-1.5 group-hover:bg-slate-50">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{e.name}</div>
                      <div className="truncate text-xs text-slate-500"><span className="font-mono">{e.employeeId}</span>{e.designation ? ` · ${e.designation}` : ''}</div>
                    </div>
                    {canEdit && allowed.length > 0 && (
                      <button type="button" onClick={() => onRandomOff(e)} title="Random day off each week (today onwards)" aria-label={`Random day off for ${e.name}`}
                        className="shrink-0 rounded border border-slate-200 px-1.5 py-0.5 text-xs text-slate-500 hover:border-slate-300 hover:bg-white hover:text-slate-800">
                        ⚄ Off
                      </button>
                    )}
                  </div>
                </td>
                {cells.map(({ d, c }) => (
                  <RosterCell key={d} c={c} shift={c.shiftId ? shiftById.get(c.shiftId) : undefined} shifts={view.shifts} narrow={narrow}
                    holiday={holidays.get(d)} att={attendance.get(cellKey(e.id, d))} leave={leave.get(cellKey(e.id, d))}
                    past={d < view.today} today={d === view.today} beforeHire={d < e.hiredDate}
                    onClick={canEdit && d >= e.hiredDate ? (rect) => onCell(e, d, rect) : undefined} />
                ))}
                <td className="z-10 border-b border-l bg-white sm:sticky sm:right-0 px-3 py-1.5 align-middle shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.15)] group-hover:bg-slate-50">
                  <Summary cells={cells.map((x) => x.c)} shifts={view.shifts} shiftById={shiftById} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RosterCell({ c, shift, shifts, narrow, holiday, att, leave, past, today, beforeHire, onClick }: {
  c: Cell; shift?: RosterShift; shifts: RosterShift[]; narrow: boolean; holiday?: string; att?: string;
  leave?: { name: string; half: boolean }; past: boolean; today: boolean; beforeHire: boolean; onClick?: (rect: DOMRect) => void;
}) {
  const pending = !c.staged && c.entry && c.entry.state !== 'ACTIVE';
  const removal = !c.staged && c.entry?.state === 'REMOVAL_PENDING';
  const dot = att ? ATT_DOT[att] : undefined;
  const label = c.kind === 'off' ? 'OFF' : shift ? (narrow ? shiftCode(shift) : shift.name) : c.kind === 'shift' ? '?' : '';
  const tip = [
    c.kind === 'off' ? 'Day off' : shift ? `${shift.name} ${shiftTimes(shift)}` : 'Unassigned',
    c.staged ? 'Unsaved change' : '',
    pending ? (removal ? `Removal pending (asked by ${c.entry!.requestedBy ?? '?'}: ${c.entry!.reason ?? ''})` : `Pending approval (asked by ${c.entry!.requestedBy ?? '?'}: ${c.entry!.reason ?? ''})`) : '',
    leave ? `On leave: ${leave.name}${leave.half ? ' (half day)' : ''}` : '',
    holiday ? `Holiday: ${holiday}` : '',
    dot ? `Attendance: ${dot.label}` : '',
  ].filter(Boolean).join('\n');
  const chip = c.kind === 'off' ? OFF_CLS : c.kind === 'shift' && shift ? shiftColor(shifts, shift.id) : '';
  return (
    <td className={`relative border-b border-l p-0.5 ${holiday ? 'bg-rose-50/60' : today ? 'bg-brand-50/40' : past ? 'bg-slate-50/60' : ''} ${beforeHire ? 'bg-slate-100' : ''}`}>
      <button
        type="button" disabled={!onClick} onClick={(ev) => onClick?.(ev.currentTarget.getBoundingClientRect())} title={tip} aria-label={tip.replace(/\n/g, ', ')}
        className={`relative flex h-9 w-full items-center justify-center rounded border text-xs font-medium ${chip || 'border-transparent text-slate-300'}
          ${c.staged ? 'ring-2 ring-blue-400 ring-offset-1' : ''} ${c.staged?.action === 'CLEAR' && c.entry ? 'border-dashed border-blue-300 bg-white' : ''}
          ${onClick ? 'cursor-pointer hover:brightness-95' : 'cursor-default'}`}
      >
        <span className={`truncate px-0.5 ${removal ? 'line-through opacity-60' : ''}`}>{label || (onClick ? '+' : '')}</span>
        {pending && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-1 ring-white" />}
        {leave && <span className="absolute bottom-0 left-0.5 text-[9px] font-semibold text-sky-700">L</span>}
        {dot && <span className={`absolute bottom-0.5 right-0.5 h-1.5 w-1.5 rounded-full ${dot.cls}`} />}
      </button>
    </td>
  );
}

function Summary({ cells, shifts, shiftById }: { cells: Cell[]; shifts: RosterShift[]; shiftById: Map<number, RosterShift> }) {
  const counts = new Map<number, number>();
  let off = 0, none = 0, minutes = 0;
  const pending = cells.some((c) => !c.staged && c.entry && c.entry.state !== 'ACTIVE');
  for (const c of cells) {
    if (c.kind === 'off') off++;
    else if (c.kind === 'none') none++;
    else if (c.shiftId) {
      counts.set(c.shiftId, (counts.get(c.shiftId) ?? 0) + 1);
      const s = shiftById.get(c.shiftId);
      if (s) minutes += dutyMinutes(s);
    }
  }
  const used = [...counts.entries()].map(([id, n]) => ({ s: shiftById.get(id), n })).filter((x): x is { s: RosterShift; n: number } => !!x.s);
  const tip = [
    ...used.map(({ s, n }) => `${s.name} (${shiftTimes(s)}): ${n}`),
    `Day off: ${off}`, `Total duty: ${hours(minutes)}`, `Unassigned: ${none}`, pending ? 'Some days wait for approval' : '',
  ].filter(Boolean).join('\n');
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs" title={tip}>
      {pending && <span className="h-2 w-2 rounded-full bg-amber-500" aria-label="Some days wait for approval" />}
      {used.map(({ s, n }) => <span key={s.id} className={`rounded border px-1.5 py-0.5 font-medium ${shiftColor(shifts, s.id)}`}>{shiftCode(s)} {n}</span>)}
      {off > 0 && <span className={`rounded border px-1.5 py-0.5 font-medium ${OFF_CLS}`}>OFF {off}</span>}
      <span className="text-slate-600">{hours(minutes)}</span>
      {none > 0 && <span className="text-slate-400">· {none} open</span>}
    </div>
  );
}

/** An employee's own month as a calendar: one box per day with the duty, leave, holiday and attendance. */
export function MyCalendar({ view, days, entries }: { view: RosterView; days: string[]; entries: Map<string, RosterEntry> }) {
  const me = view.employees[0];
  const holidays = new Map(view.holidays.map((h) => [h.date, h.name]));
  const attendance = new Map(view.attendance.map((a) => [a.date, a.status]));
  const leave = new Map(view.leave.map((l) => [l.date, l]));
  const shiftById = new Map(view.shifts.map((s) => [s.id, s]));
  const lead = (weekday(days[0]) - 6 + 7) % 7; // weeks start on Saturday
  const order = [6, 0, 1, 2, 3, 4, 5];
  return (
    <div className="rounded-lg border bg-white p-2 sm:p-3">
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-slate-500">
        {order.map((d) => <div key={d} className="py-1">{DOW[d]}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => <div key={`x${i}`} />)}
        {days.map((d) => {
          const c = cellOf(entries, new Map(), me.id, d);
          const s = c.shiftId ? shiftById.get(c.shiftId) : undefined;
          const hol = holidays.get(d);
          const lv = leave.get(d);
          const dot = ATT_DOT[attendance.get(d) ?? ''];
          const pending = c.entry && c.entry.state !== 'ACTIVE';
          return (
            <div key={d} className={`min-h-[72px] rounded-md border p-1 text-left sm:min-h-[92px] sm:p-1.5 ${d === view.today ? 'border-brand-600 ring-1 ring-brand-600' : ''} ${hol ? 'bg-rose-50' : d < view.today ? 'bg-slate-50' : ''}`}>
              <div className="flex items-center justify-between text-xs">
                <span className={d === view.today ? 'font-semibold text-brand-700' : 'text-slate-600'}>{Number(d.slice(8))}</span>
                {dot && <span className={`h-2 w-2 rounded-full ${dot.cls}`} title={dot.label} />}
              </div>
              {c.kind !== 'none' && (
                <div className={`mt-1 truncate rounded border px-1 py-0.5 text-[11px] font-medium ${c.kind === 'off' ? OFF_CLS : s ? shiftColor(view.shifts, s.id) : ''}`} title={s ? `${s.name} ${shiftTimes(s)}` : 'Day off'}>
                  {c.kind === 'off' ? <><span className="sm:hidden">OFF</span><span className="hidden sm:inline">Day off</span></> : s ? <><span className="sm:hidden">{shiftCode(s)}</span><span className="hidden sm:inline">{s.name}</span></> : '?'}
                  {pending && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle" title="Waiting for approval" />}
                </div>
              )}
              {s && <div className="mt-0.5 hidden text-[11px] text-slate-500 sm:block">{shiftTimes(s)}</div>}
              {lv && <div className="mt-0.5 truncate text-[11px] font-medium text-sky-700" title={lv.name}>{lv.half ? '½ ' : ''}{lv.name}</div>}
              {hol && <div className="mt-0.5 truncate text-[11px] text-rose-700" title={hol}>{hol}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
