'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  addDays, DOW, Edit, eachDay, monthIndex, random, RosterEmployee, RosterEntry, RosterView, shiftCode, shiftColor, shiftsFor, shiftTimes, shuffle, weekday, weekStart, OFF_CLS,
} from '@/lib/roster';
import { btnPrimary, btnSecondary, Field, inputCls, Modal, NoticeBar } from '@/components/ui';
import { Cell, cellOf } from './RosterGrid';

export type Staged = { employeeId: number; date: string; edit: Edit }[];
type Ctx = { view: RosterView; entries: Map<string, RosterEntry>; edits: Map<string, Edit> };

/** Small menu next to the clicked cell: a shift, a day off, clear, or undo the unsaved edit. */
export function CellMenu({ view, employee, date, rect, cell, onPick, onUndo, onClose }: {
  view: RosterView; employee: RosterEmployee; date: string; rect: DOMRect; cell: Cell;
  onPick: (e: Edit) => void; onUndo: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (ev: MouseEvent) => { if (ref.current && !ref.current.contains(ev.target as Node)) onClose(); };
    const key = (ev: KeyboardEvent) => ev.key === 'Escape' && onClose();
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    ref.current?.querySelector('button')?.focus();
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key); };
  }, [onClose]);
  const allowed = shiftsFor(view.shifts, employee);
  const width = 240;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  const below = rect.bottom + 4 + 320 < window.innerHeight;
  const style = below ? { left, top: rect.bottom + 4, width } : { left, bottom: window.innerHeight - rect.top + 4, width };
  const past = date < view.today;
  const item = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100 focus:bg-slate-100 focus:outline-none';
  return (
    <div ref={ref} role="menu" style={style} className="fixed z-50 rounded-lg border bg-white p-1.5 shadow-lg">
      <div className="px-2 pb-1.5 pt-0.5 text-xs text-slate-500">
        <span className="font-medium text-slate-700">{employee.name}</span> · {DOW[weekday(date)]} {date}
        {past && <div className="mt-0.5 text-amber-700">Past date: needs a reason{view.pastApplies ? '' : ' and HR approval'}.</div>}
      </div>
      <div className="max-h-64 overflow-y-auto">
        {allowed.map((s) => (
          <button key={s.id} type="button" role="menuitem" className={item} onClick={() => onPick({ action: 'SHIFT', shiftId: s.id })}>
            <span className={`w-10 shrink-0 rounded border px-1 py-0.5 text-center text-xs font-medium ${shiftColor(view.shifts, s.id)}`}>{shiftCode(s)}</span>
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
            <span className="shrink-0 text-xs text-slate-500">{shiftTimes(s)}</span>
          </button>
        ))}
        {!allowed.length && <p className="px-2 py-1.5 text-sm text-slate-500">No shifts for this department.</p>}
      </div>
      <div className="mt-1 border-t pt-1">
        <button type="button" role="menuitem" className={item} onClick={() => onPick({ action: 'OFF' })}>
          <span className={`w-10 shrink-0 rounded border px-1 py-0.5 text-center text-xs font-medium ${OFF_CLS}`}>OFF</span> Day off
        </button>
        {(cell.kind !== 'none' || cell.entry) && <button type="button" role="menuitem" className={item} onClick={() => onPick({ action: 'CLEAR' })}><span className="w-10 text-center text-slate-400">✕</span> Clear</button>}
        {cell.staged && <button type="button" role="menuitem" className={item} onClick={onUndo}><span className="w-10 text-center text-slate-400">↶</span> Undo this change</button>}
      </div>
    </div>
  );
}

/** One random weekly day off per week for one employee; other days off in those weeks go back to a shift. */
export function randomDayOff({ view, entries, edits }: Ctx, e: RosterEmployee, days: string[]): Staged {
  const rnd = random();
  const allowed = shiftsFor(view.shifts, e);
  const fallback = allowed.find((s) => s.id === e.defaultShiftId) ?? allowed[0];
  const open = days.filter((d) => d >= view.today && d >= e.hiredDate);
  const weeks = new Map<string, string[]>();
  for (const d of open) { const w = weekStart(d); if (!weeks.has(w)) weeks.set(w, []); weeks.get(w)!.push(d); }
  const out: Staged = [];
  for (const ws of weeks.values()) {
    const off = ws[Math.floor(rnd() * ws.length)];
    for (const d of ws) {
      const c = cellOf(entries, edits, e.id, d);
      if (d === off) out.push({ employeeId: e.id, date: d, edit: { action: 'OFF' } });
      else if (c.kind === 'off' && fallback) out.push({ employeeId: e.id, date: d, edit: { action: 'SHIFT', shiftId: fallback.id } });
    }
  }
  return out;
}

const check = 'h-4 w-4 rounded border-slate-300 text-brand-600';

/** Random Roster: a weekly day off for everyone and a fair mix of shifts, from today on, for the days on screen. */
export function RandomRosterForm({ ctx, days, onApply, onClose }: { ctx: Ctx; days: string[]; onApply: (s: Staged) => void; onClose: () => void }) {
  const { view, entries, edits } = ctx;
  const usable = view.shifts.filter((s) => view.employees.some((e) => shiftsFor(view.shifts, e).includes(s)));
  const [chosen, setChosen] = useState<number[]>(usable.map((s) => s.id));
  const [keep, setKeep] = useState(true);
  const [dayOff, setDayOff] = useState(true);
  const open = days.filter((d) => d >= view.today);

  function submit(ev: FormEvent) {
    ev.preventDefault();
    const rnd = random();
    const out: Staged = [];
    const order = shuffle(view.employees, rnd);
    const offDay = new Map<string, string>(); // employee:week -> date
    order.forEach((e, i) => {
      const mine = shiftsFor(view.shifts, e).filter((s) => chosen.includes(s.id));
      if (!mine.length) return;
      open.forEach((d, di) => {
        if (d < e.hiredDate) return;
        if (keep && cellOf(entries, edits, e.id, d).kind !== 'none') return;
        if (dayOff) {
          const wk = `${e.id}:${weekStart(d)}`;
          if (!offDay.has(wk)) offDay.set(wk, addDays(weekStart(d), Math.floor(rnd() * 7)));
          if (offDay.get(wk) === d) { out.push({ employeeId: e.id, date: d, edit: { action: 'OFF' } }); return; }
        }
        // employee i on day di gets shift (i + di): every day is spread over the shifts, and each person rotates
        out.push({ employeeId: e.id, date: d, edit: { action: 'SHIFT', shiftId: mine[(i + di) % mine.length].id } });
      });
    });
    onApply(out);
  }

  return (
    <Modal title="Random Roster" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <p className="text-sm text-slate-600">
          Fills {open.length ? `${open[0]} to ${open[open.length - 1]}` : 'nothing (all days on screen are past)'} for the {view.employees.length} people on screen.
          Nothing is saved until you press Save.
        </p>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Shifts to use</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {usable.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className={check} checked={chosen.includes(s.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, s.id] : chosen.filter((x) => x !== s.id))} />
                {s.name} <span className="text-xs text-slate-500">{shiftTimes(s)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className={check} checked={dayOff} onChange={(e) => setDayOff(e.target.checked)} /> One random day off per week for each person</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className={check} checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep days that are already planned</label>
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={!chosen.length || !open.length}>Fill roster</button>
        </div>
      </form>
    </Modal>
  );
}

type Mode = 'SHIFT' | 'ROTATE' | 'OFF' | 'CLEAR';

/** Assign Multiple: many employees × many days, one shift, a monthly rotation, a day off, or clear. */
export function AssignMultipleForm({ ctx, from, to, onApply, onClose }: { ctx: Ctx; from: string; to: string; onApply: (s: Staged) => void; onClose: () => void }) {
  const { view, entries, edits } = ctx;
  const [people, setPeople] = useState<number[]>(view.employees.map((e) => e.id));
  const [start, setStart] = useState(from < view.today && view.pastApplies === false ? view.today : from);
  const [end, setEnd] = useState(to);
  const [dows, setDows] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [mode, setMode] = useState<Mode>('SHIFT');
  const [shiftId, setShiftId] = useState('');
  const [rotation, setRotation] = useState<number[]>([]);
  const [keep, setKeep] = useState(false);
  const [error, setError] = useState('');
  const chosenEmps = view.employees.filter((e) => people.includes(e.id));
  const usable = view.shifts.filter((s) => chosenEmps.some((e) => shiftsFor(view.shifts, e).includes(s)));

  function submit(ev: FormEvent) {
    ev.preventDefault();
    setError('');
    if (!start || !end || end < start) return setError('Choose a valid date range.');
    const dates = eachDay(start, end).filter((d) => dows.includes(weekday(d)));
    if (eachDay(start, end).length > 62) return setError('Choose at most 62 days at a time.');
    if (mode === 'ROTATE' && rotation.length < 2) return setError('Pick at least two shifts to rotate.');
    const out: Staged = [];
    let skipped = 0;
    chosenEmps.forEach((e, i) => {
      const allowed = shiftsFor(view.shifts, e).map((s) => s.id);
      for (const d of dates) {
        if (d < e.hiredDate) continue;
        if (keep && cellOf(entries, edits, e.id, d).kind !== 'none') continue;
        let edit: Edit;
        if (mode === 'OFF' || mode === 'CLEAR') edit = { action: mode };
        else {
          // rotation: person i works shift (i + month) for a whole month, then moves to the next one
          const id = mode === 'SHIFT' ? Number(shiftId) : rotation[(i + monthIndex(d)) % rotation.length];
          if (!allowed.includes(id)) { skipped++; continue; }
          edit = { action: 'SHIFT', shiftId: id };
        }
        out.push({ employeeId: e.id, date: d, edit });
      }
    });
    if (!out.length) return setError(skipped ? 'None of the chosen people can work that shift (it belongs to another department).' : 'Nothing to change for these choices.');
    onApply(out);
  }

  const toggle = (xs: number[], x: number, on: boolean) => (on ? [...xs, x] : xs.filter((y) => y !== x));
  return (
    <Modal title="Assign Multiple" onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4">
        <fieldset>
          <legend className="mb-1.5 flex w-full items-center justify-between text-sm font-medium text-slate-700">
            <span>People ({people.length} of {view.employees.length})</span>
            <span className="space-x-3 text-xs font-normal">
              <button type="button" className="text-brand-700 hover:underline" onClick={() => setPeople(view.employees.map((e) => e.id))}>All</button>
              <button type="button" className="text-brand-700 hover:underline" onClick={() => setPeople([])}>None</button>
            </span>
          </legend>
          <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
            {view.employees.map((e) => (
              <label key={e.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className={check} checked={people.includes(e.id)} onChange={(ev) => setPeople(toggle(people, e.id, ev.target.checked))} />
                <span className="truncate">{e.name}</span> <span className="font-mono text-xs text-slate-500">{e.employeeId}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From *"><input type="date" required value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} /></Field>
          <Field label="To *"><input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} /></Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Days of the week</legend>
          <div className="flex flex-wrap gap-1.5">
            {[6, 0, 1, 2, 3, 4, 5].map((d) => (
              <label key={d} className={`cursor-pointer rounded-md border px-2.5 py-1 text-sm ${dows.includes(d) ? 'border-brand-600 bg-brand-50 text-brand-800' : 'text-slate-600'}`}>
                <input type="checkbox" className="sr-only" checked={dows.includes(d)} onChange={(e) => setDows(toggle(dows, d, e.target.checked))} />{DOW[d]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Assign</legend>
          <div className="grid gap-1.5 text-sm sm:grid-cols-2">
            {([['SHIFT', 'One shift'], ['ROTATE', 'Rotate shifts month to month'], ['OFF', 'Day off'], ['CLEAR', 'Clear the days']] as [Mode, string][]).map(([m, l]) => (
              <label key={m} className="flex items-center gap-2"><input type="radio" name="mode" className="h-4 w-4 text-brand-600" checked={mode === m} onChange={() => setMode(m)} /> {l}</label>
            ))}
          </div>
        </fieldset>
        {mode === 'SHIFT' && (
          <Field label="Shift *">
            <select required value={shiftId} onChange={(e) => setShiftId(e.target.value)} className={inputCls}>
              <option value="">Choose…</option>
              {usable.map((s) => <option key={s.id} value={s.id}>{s.name} ({shiftTimes(s)})</option>)}
            </select>
          </Field>
        )}
        {mode === 'ROTATE' && (
          <div>
            <p className="mb-1.5 text-sm text-slate-600">Pick the shifts in rotation order. People are spread over them, and each month everyone moves on to the next shift.</p>
            <div className="flex flex-wrap gap-1.5">
              {usable.map((s) => {
                const pos = rotation.indexOf(s.id);
                return (
                  <button key={s.id} type="button" onClick={() => setRotation(pos >= 0 ? rotation.filter((x) => x !== s.id) : [...rotation, s.id])}
                    className={`rounded-md border px-2.5 py-1 text-sm ${pos >= 0 ? 'border-brand-600 bg-brand-50 text-brand-800' : 'text-slate-600'}`}>
                    {pos >= 0 && <span className="mr-1 font-semibold">{pos + 1}.</span>}{s.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {mode !== 'CLEAR' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className={check} checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Only fill days that are not planned yet</label>}
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={!people.length || !dows.length}>Stage changes</button>
        </div>
      </form>
    </Modal>
  );
}

/** Past dates need a reason before saving. */
export function ReasonForm({ count, pastApplies, busy, error, onSave, onClose }: {
  count: number; pastApplies: boolean; busy: boolean; error: string; onSave: (reason: string) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <Modal title="Reason for past dates" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(reason.trim()); }} className="grid gap-4">
        <p className="text-sm text-slate-700">
          {count} change(s) are on past dates.{' '}
          {pastApplies ? 'They apply right away and attendance is recalculated.' : 'They will wait for HR approval; until then the old duty stays.'}
        </p>
        <Field label="Reason *"><textarea required maxLength={300} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Back</button>
          <button className={btnPrimary} disabled={busy || !reason.trim()}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
