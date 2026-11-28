'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { Department } from '@/lib/hr';
import {
  addDays, addMonths, cellKey, dayLabel, Edit, eachDay, longDate, monthEnd, monthLabel, monthStart, OFF_CLS, RosterEmployee, RosterEntry, RosterView,
  shiftColor, shiftsFor, shiftTimes, weekStart,
} from '@/lib/roster';
import { cellOf, MyCalendar, RosterGrid } from '@/components/roster/RosterGrid';
import { AssignMultipleForm, CellMenu, randomDayOff, RandomRosterForm, ReasonForm, Staged } from '@/components/roster/RosterTools';
import { btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Notice, NoticeBar, PageHeader } from '@/components/ui';

type Span = 'week' | 'month';

export default function RosterPage() {
  const { token, user } = useAuth();
  const role = user?.role;
  const isEmployee = role === 'EMPLOYEE';
  const allDepts = role === 'HR' || role === 'ADMIN' || role === 'DIRECTOR';
  const qc = useQueryClient();

  const [span, setSpan] = useState<Span>(isEmployee ? 'month' : 'week');
  const [anchor, setAnchor] = useState(() => new Date().toISOString().slice(0, 10));
  const [departmentId, setDepartmentId] = useState('');
  const from = span === 'week' ? weekStart(anchor) : monthStart(anchor);
  const to = span === 'week' ? addDays(from, 6) : monthEnd(anchor);
  const days = useMemo(() => eachDay(from, to), [from, to]);

  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }), enabled: allDepts });
  const params = new URLSearchParams({ from, to });
  if (departmentId) params.set('departmentId', departmentId);
  const q = useQuery({ queryKey: ['roster', params.toString()], queryFn: () => api<RosterView>(`/roster?${params}`, { token }), placeholderData: (prev) => prev });

  const [edits, setEdits] = useState<Map<string, Edit>>(new Map());
  const [menu, setMenu] = useState<{ e: RosterEmployee; date: string; rect: DOMRect } | null>(null);
  const [form, setForm] = useState<'random' | 'multiple' | 'reason' | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [coverageDate, setCoverageDate] = useState('');

  const view = q.data;
  const entries = useMemo(() => new Map((view?.entries ?? []).map((r) => [cellKey(r.employeeId, r.date), r])), [view]);
  const today = view?.today ?? anchor;
  const covDate = coverageDate && coverageDate >= from && coverageDate <= to ? coverageDate : today >= from && today <= to ? today : from;

  // warn before leaving with unsaved edits
  useEffect(() => {
    if (!edits.size) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [edits.size]);

  /** Stage edits; an edit that matches what is saved is dropped instead. */
  function stage(list: Staged) {
    setEdits((prev) => {
      const next = new Map(prev);
      for (const { employeeId, date, edit } of list) {
        const key = cellKey(employeeId, date);
        const saved = entries.get(key);
        const same = edit.action === 'CLEAR'
          ? !saved
          : saved && saved.state === 'ACTIVE' && (edit.action === 'OFF' ? saved.isOff : !saved.isOff && saved.shiftId === edit.shiftId);
        if (same) next.delete(key);
        else next.set(key, edit);
      }
      return next;
    });
    setNotice(null);
  }

  async function save(reason?: string) {
    const changes = [...edits.entries()].map(([k, e]) => {
      const [employeeId, date] = k.split(':');
      return { employeeId: Number(employeeId), date, action: e.action, ...(e.action === 'SHIFT' ? { shiftId: e.shiftId } : {}) };
    });
    const past = changes.filter((c) => c.date < today).length;
    if (past && !reason) { setSaveError(''); setForm('reason'); return; }
    setBusy(true);
    setSaveError('');
    try {
      const r = await api<{ message: string }>('/roster', { token, method: 'PUT', body: { changes, ...(reason ? { reason } : {}) } });
      setEdits(new Map());
      setForm(null);
      setNotice({ ok: true, text: r.message });
      await qc.invalidateQueries({ queryKey: ['roster'] });
      qc.invalidateQueries({ queryKey: ['roster-approvals'] });
    } catch (err) {
      if (form === 'reason') setSaveError(errText(err));
      else setNotice({ ok: false, text: errText(err) });
    } finally {
      setBusy(false);
    }
  }

  const move = (n: number) => setAnchor(span === 'week' ? addDays(from, 7 * n) : addMonths(from, n));
  const canEdit = !!view?.canEdit;
  const outside = [...edits.keys()].filter((k) => { const d = k.split(':')[1]; return d < from || d > to; }).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title={isEmployee ? 'My Calendar' : 'Duty Roster'}
        text={isEmployee ? 'Your planned duty. Days without a duty follow your usual shift.'
          : 'Click a day to give a shift or a day off. Changes are staged until you press Save. Past dates need a reason.'}
        actions={canEdit && view && view.employees.length > 0 ? (
          <>
            <button className={btnSecondary} onClick={() => setForm('multiple')}>Assign Multiple</button>
            <button className={btnSecondary} onClick={() => setForm('random')}>Random Roster</button>
          </>
        ) : undefined}
      />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}

      <div className="flex flex-wrap items-end gap-3">
        <div className="inline-flex rounded-md border bg-white p-0.5" role="group" aria-label="View">
          {(['week', 'month'] as Span[]).map((s) => (
            <button key={s} type="button" onClick={() => setSpan(s)} aria-pressed={span === s}
              className={`rounded px-3 py-1.5 text-sm font-medium ${span === s ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
              {s === 'week' ? 'Week' : 'Month'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" className={btnSecondary} onClick={() => move(-1)} aria-label="Previous">‹</button>
          <button type="button" className={btnSecondary} onClick={() => setAnchor(today)}>Today</button>
          <button type="button" className={btnSecondary} onClick={() => move(1)} aria-label="Next">›</button>
        </div>
        <h2 className="min-w-[200px] pb-2 text-base font-semibold">{span === 'month' ? monthLabel(from) : `${dayLabel(from)} – ${dayLabel(to)} ${to.slice(0, 4)}`}</h2>
        {allDepts && (
          <Field label="Department" className="ml-auto w-56">
            <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputCls}>
              <option value="">All departments</option>
              {(Array.isArray(depts.data) ? depts.data : []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
        )}
      </div>

      {q.isError ? <NoticeBar notice={{ ok: false, text: errText(q.error) }} />
        : !view ? <p className="text-sm text-slate-500">Loading…</p>
        : !view.employees.length ? <EmptyState title="Nobody to show" text={departmentId ? 'This department has no active employees.' : 'There are no active employees yet.'} />
        : (
          <>
            {!isEmployee && <Stats view={view} days={days} entries={entries} edits={edits} covDate={covDate} />}
            {isEmployee ? <MyCalendar view={view} days={days} entries={entries} /> : <RosterGrid view={view} days={days} entries={entries} edits={edits} canEdit={canEdit}
              coverageDate={covDate} onCoverageDate={setCoverageDate}
              onCell={(e, date, rect) => setMenu({ e, date, rect })}
              onRandomOff={(e) => stage(randomDayOff({ view, entries, edits }, e, days))} />}
            <Legend view={view} />
          </>
        )}

      {edits.size > 0 && (
        <div className="sticky bottom-3 z-30 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 shadow-md">
          <p className="text-sm text-blue-900">
            <span className="font-semibold">{edits.size} unsaved change{edits.size === 1 ? '' : 's'}</span>
            {outside > 0 && ` (${outside} outside this view)`}
            {[...edits.keys()].some((k) => k.split(':')[1] < today) && (view?.pastApplies ? ' · includes past dates (reason needed)' : ' · past dates will wait for HR approval')}
          </p>
          <div className="flex gap-2">
            <button type="button" className={btnSecondary} onClick={() => setEdits(new Map())} disabled={busy}>Discard</button>
            <button type="button" className={btnPrimary} onClick={() => save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}

      {menu && view && (
        <CellMenu view={view} employee={menu.e} date={menu.date} rect={menu.rect} cell={cellOf(entries, edits, menu.e.id, menu.date)}
          onPick={(edit) => { stage([{ employeeId: menu.e.id, date: menu.date, edit }]); setMenu(null); }}
          onUndo={() => { setEdits((p) => { const n = new Map(p); n.delete(cellKey(menu.e.id, menu.date)); return n; }); setMenu(null); }}
          onClose={() => setMenu(null)} />
      )}
      {form === 'random' && view && <RandomRosterForm ctx={{ view, entries, edits }} days={days} onClose={() => setForm(null)} onApply={(s) => { stage(s); setForm(null); }} />}
      {form === 'multiple' && view && <AssignMultipleForm ctx={{ view, entries, edits }} from={from} to={to} onClose={() => setForm(null)} onApply={(s) => { stage(s); setForm(null); }} />}
      {form === 'reason' && view && (
        <ReasonForm count={[...edits.keys()].filter((k) => k.split(':')[1] < today).length} pastApplies={view.pastApplies} busy={busy} error={saveError}
          onSave={(r) => save(r)} onClose={() => setForm(null)} />
      )}
    </div>
  );
}

function Stats({ view, days, entries, edits, covDate }: { view: RosterView; days: string[]; entries: Map<string, RosterEntry>; edits: Map<string, Edit>; covDate: string }) {
  let shifts = 0, off = 0;
  for (const e of view.employees) for (const d of days) {
    const c = cellOf(entries, edits, e.id, d);
    if (c.kind === 'shift') shifts++;
    else if (c.kind === 'off') off++;
  }
  const pending = view.entries.filter((r) => r.state !== 'ACTIVE').length;
  // coverage: people per shift on one day
  const usable = view.shifts.filter((s) => view.employees.some((e) => shiftsFor(view.shifts, e).includes(s)));
  const per = new Map<number, number>();
  let covOff = 0, covNone = 0;
  for (const e of view.employees) {
    const c = cellOf(entries, edits, e.id, covDate);
    if (c.kind === 'shift' && c.shiftId) per.set(c.shiftId, (per.get(c.shiftId) ?? 0) + 1);
    else if (c.kind === 'off') covOff++;
    else covNone++;
  }
  const card = 'rounded-lg border bg-white p-4';
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,2fr)]">
      <div className={card}><div className="text-sm text-slate-500">Team Size</div><div className="mt-1 text-2xl font-semibold">{view.employees.length}</div></div>
      <div className={card}><div className="text-sm text-slate-500">Shifts Assigned</div><div className="mt-1 text-2xl font-semibold">{shifts}</div><div className="text-xs text-slate-500">in this {days.length > 7 ? 'month' : 'week'}</div></div>
      <div className={card}><div className="text-sm text-slate-500">Days Off</div><div className="mt-1 text-2xl font-semibold">{off}</div></div>
      <div className={card}>
        <div className="text-sm text-slate-500">Pending Approval</div>
        <div className={`mt-1 text-2xl font-semibold ${pending ? 'text-amber-700' : ''}`}>{pending}</div>
        {pending > 0 && view.pastApplies && <Link href="/roster/approvals" className="text-xs text-brand-700 hover:underline">Open approvals</Link>}
      </div>
      <div className={`${card} sm:col-span-2 lg:col-span-4 xl:col-span-1`}>
        <div className="text-sm text-slate-500">Today&apos;s Coverage <span className="text-slate-400">· {longDate(covDate)}</span></div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          {usable.map((s) => {
            const n = per.get(s.id) ?? 0;
            return (
              <span key={s.id} title={`${s.name} ${shiftTimes(s)}`} className={`rounded border px-2 py-1 font-medium ${n ? shiftColor(view.shifts, s.id) : 'border-red-200 bg-red-50 text-red-700'}`}>
                {s.name} <span className="font-semibold">{n}</span>
              </span>
            );
          })}
          <span className={`rounded border px-2 py-1 font-medium ${OFF_CLS}`}>OFF <span className="font-semibold">{covOff}</span></span>
          <span className="rounded border border-dashed px-2 py-1 text-slate-500">Unassigned <span className="font-semibold">{covNone}</span></span>
        </div>
        <p className="mt-1.5 text-[11px] text-slate-400">Click a date in the header to see another day.</p>
      </div>
    </div>
  );
}

function Legend({ view }: { view: RosterView }) {
  const usable = view.shifts.filter((s) => view.employees.some((e) => shiftsFor(view.shifts, e).includes(s)));
  const item = 'flex items-center gap-1.5';
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600">
      {usable.map((s) => <span key={s.id} className={item}><span className={`h-3 w-3 rounded border ${shiftColor(view.shifts, s.id)}`} />{s.name} {shiftTimes(s)}</span>)}
      <span className={item}><span className={`h-3 w-3 rounded border ${OFF_CLS}`} />Day off</span>
      <span className={item}><span className="h-2 w-2 rounded-full bg-amber-500" />Waiting for approval</span>
      {view.canEdit && <span className={item}><span className="h-3 w-3 rounded ring-2 ring-blue-400" />Unsaved</span>}
      <span className={item}><span className="font-semibold text-sky-700">L</span>On leave</span>
      <span className={item}><span className="h-3 w-3 rounded bg-rose-100" />Holiday</span>
      <span className={item}><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Present</span>
      <span className={item}><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />Late / short</span>
      <span className={item}><span className="h-1.5 w-1.5 rounded-full bg-red-500" />Absent</span>
    </div>
  );
}
