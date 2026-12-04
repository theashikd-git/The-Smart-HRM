'use client';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Holiday, HOLIDAY_TYPE_LABEL, HolidayType, holidayRange, todayYmd } from '@/lib/holidays';
import { Badge, btnDanger, btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Modal, Notice, NoticeBar, PageHeader } from '@/components/ui';

export default function HolidaysPage() {
  const { token, user } = useAuth();
  const qc = useQueryClient();
  const [year, setYear] = useState(new Date().getFullYear());
  const [editing, setEditing] = useState<Holiday | 'new' | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const { can } = usePermissions();
  const canManage = can('holidays.manage');
  const list = useQuery({ queryKey: ['holidays', year], queryFn: () => api<Holiday[]>(`/holidays?year=${year}`, { token }), enabled: !!token });
  const del = useMutation({
    mutationFn: (h: Holiday) => api<{ message: string }>(`/holidays/${h.id}`, { token, method: 'DELETE' }),
    onSuccess: (r) => { setNotice({ ok: true, text: r.message }); qc.invalidateQueries({ queryKey: ['holidays'] }); },
    onError: (e) => setNotice({ ok: false, text: errText(e) }),
  });
  const rows = Array.isArray(list.data) ? list.data : [];
  const today = todayYmd();
  const next = rows.find((h) => h.endDate >= today);
  const totalDays = rows.reduce((n, h) => n + h.days, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Holidays"
        text="Government and company holidays. Attendance shows Holiday instead of Absent on these dates."
        actions={canManage && <button className={btnPrimary} onClick={() => setEditing('new')}>+ Add holiday</button>}
      />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-md border bg-white text-sm" role="group" aria-label="Year">
          <button className="px-3 py-1.5 text-slate-600 hover:bg-slate-50" onClick={() => setYear(year - 1)} aria-label="Previous year">‹</button>
          <span className="min-w-[64px] border-x px-3 py-1.5 text-center font-medium">{year}</span>
          <button className="px-3 py-1.5 text-slate-600 hover:bg-slate-50" onClick={() => setYear(year + 1)} aria-label="Next year">›</button>
        </div>
        {rows.length > 0 && (
          <p className="text-sm text-slate-600">
            {rows.length} holiday{rows.length === 1 ? '' : 's'}, {totalDays} day{totalDays === 1 ? '' : 's'} off
            {next && <> · Next: <span className="font-medium text-slate-800">{next.name}</span> ({holidayRange(next)})</>}
          </p>
        )}
      </div>

      {list.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(list.error) }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState title={`No holidays for ${year}`} text={canManage ? 'Add government holidays such as Victory Day or Eid, and any hospital holidays.' : 'HR has not added holidays for this year yet.'} />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Holiday</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Days</th>
                {canManage && <th className="px-4 py-3 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((h) => {
                const past = h.endDate < today;
                return (
                  <tr key={h.id} className={past ? 'text-slate-500' : ''}>
                    <td className="whitespace-nowrap px-4 py-3">
                      {holidayRange(h)}
                      {h.startDate <= today && today <= h.endDate && <span className="ml-2"><Badge tone="green">Today</Badge></span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className={past ? '' : 'font-medium text-slate-900'}>{h.name}</div>
                      {h.description && <div className="text-xs text-slate-500">{h.description}</div>}
                    </td>
                    <td className="px-4 py-3"><Badge tone={h.type === 'GOVERNMENT' ? 'slate' : 'amber'}>{HOLIDAY_TYPE_LABEL[h.type]}</Badge></td>
                    <td className="px-4 py-3">{h.days}</td>
                    {canManage && (
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <button className={btnSecondary} onClick={() => setEditing(h)}>Edit</button>
                          <button className={btnDanger} disabled={del.isPending} onClick={() => window.confirm(`Delete holiday "${h.name}"?`) && del.mutate(h)}>Delete</button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <HolidayForm
          token={token!}
          holiday={editing === 'new' ? null : editing}
          year={year}
          onClose={() => setEditing(null)}
          onSaved={(h) => {
            setEditing(null);
            setNotice({ ok: true, text: `Holiday "${h.name}" saved.` });
            setYear(Number(h.startDate.slice(0, 4)));
            qc.invalidateQueries({ queryKey: ['holidays'] });
          }}
        />
      )}
    </div>
  );
}

function HolidayForm({ token, holiday, year, onClose, onSaved }: { token: string; holiday: Holiday | null; year: number; onClose: () => void; onSaved: (h: Holiday) => void }) {
  const defaultDay = String(new Date().getFullYear()) === String(year) ? todayYmd() : `${year}-01-01`;
  const [name, setName] = useState(holiday?.name ?? '');
  const [type, setType] = useState<HolidayType>(holiday?.type ?? 'GOVERNMENT');
  const [start, setStart] = useState(holiday?.startDate ?? defaultDay);
  const [multi, setMulti] = useState(!!holiday && holiday.days > 1);
  const [end, setEnd] = useState(holiday?.endDate ?? defaultDay);
  const [description, setDescription] = useState(holiday?.description ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = { name, type, startDate: start, endDate: multi ? end : start, description: description || (holiday ? null : undefined) };
    try {
      onSaved(holiday ? await api<Holiday>(`/holidays/${holiday.id}`, { token, method: 'PATCH', body }) : await api<Holiday>('/holidays', { token, body }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={holiday ? 'Edit holiday' : 'Add holiday'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Name *"><input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Victory Day" className={inputCls} /></Field>
        <div className="inline-flex w-fit rounded-md border p-0.5 text-sm" role="group" aria-label="Holiday type">
          {(['GOVERNMENT', 'COMPANY'] as HolidayType[]).map((t) => (
            <button type="button" key={t} onClick={() => setType(t)} className={`rounded px-3 py-1.5 ${type === t ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600'}`}>
              {HOLIDAY_TYPE_LABEL[t]}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={multi} onChange={(e) => { setMulti(e.target.checked); if (e.target.checked && end < start) setEnd(start); }} className="h-4 w-4 accent-brand-600" />
          More than one day
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={multi ? 'First day *' : 'Date *'}>
            <input type="date" required value={start} onChange={(e) => { setStart(e.target.value); if (end < e.target.value) setEnd(e.target.value); }} className={inputCls} />
          </Field>
          {multi && (
            <Field label="Last day *">
              <input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} />
            </Field>
          )}
        </div>
        <Field label="Note"><input maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" className={inputCls} /></Field>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
