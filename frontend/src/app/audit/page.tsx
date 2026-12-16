'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { AuditPage, AuditRow, Col, downloadCsv, pretty } from '@/lib/reports';
import { btnSecondary, EmptyState, errText, Field, inputCls, NoticeBar, PageHeader } from '@/components/ui';

const who = (r: AuditRow) => (r.user ? `${r.user.name}${r.user.employeeId ? ` (${r.user.employeeId})` : r.user.email ? ` (${r.user.email})` : ''}` : 'System');
const detailText = (d: unknown) => (d == null ? '' : typeof d === 'string' ? d : JSON.stringify(d));

export default function AuditLogPage() {
  const { token } = useAuth();
  const { can, ready } = usePermissions();
  const allowed = can('audit.view');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const actions = useQuery({ queryKey: ['audit-actions'], queryFn: () => api<{ action: string; count: number }[]>('/audit/actions', { token }), enabled: allowed });
  const params = new URLSearchParams({ page: String(page), pageSize: '50' });
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (action) params.set('action', action);
  if (q.trim()) params.set('q', q.trim());
  const log = useQuery({ queryKey: ['audit', params.toString()], queryFn: () => api<AuditPage>(`/audit?${params}`, { token }), enabled: allowed });
  const data = log.data;
  const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: data?.timeZone, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const filter = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  if (ready && !allowed) {
    return <EmptyState title="Audit log is not available" text="Your role does not have permission to view the audit log. An Administrator can give it on Roles & Permissions." />;
  }

  async function csv() {
    if (exporting) return;
    setExporting(true);
    setExportError('');
    // the whole filtered log, a page of 200 at a time (at most 10,000 entries)
    const all: AuditRow[] = [];
    try {
      for (let p = 1; p <= 50; p++) {
        const ps = new URLSearchParams(params);
        ps.set('page', String(p));
        ps.set('pageSize', '200');
        const r = await api<AuditPage>(`/audit?${ps}`, { token });
        all.push(...r.rows);
        if (p >= r.pages) break;
      }
    } catch (e) {
      setExportError(`Export failed: ${errText(e)}`);
      return;
    } finally {
      setExporting(false);
    }
    const cols: Col<AuditRow>[] = [
      { label: 'When', get: (r) => when(r.createdAt) },
      { label: 'User', get: who },
      { label: 'Role', get: (r) => (r.user ? pretty(r.user.role) : '') },
      { label: 'Action', get: (r) => r.action },
      { label: 'Record', get: (r) => r.entity ?? '' },
      { label: 'IP', get: (r) => r.ip ?? '' },
      { label: 'Details', get: (r) => detailText(r.details) },
    ];
    downloadCsv(`audit-log-${new Date().toISOString().slice(0, 10)}.csv`, cols, all);
  }

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <PageHeader
          title="Audit Log"
          text="Every sign-in, change and approval recorded by the system, newest first."
          actions={
            <>
              <button className={btnSecondary} onClick={csv} disabled={!data?.rows.length || exporting}>{exporting ? 'Exporting…' : 'Export CSV'}</button>
              <button className={btnSecondary} onClick={() => window.print()} disabled={!data?.rows.length}>Print</button>
            </>
          }
        />
      </div>
      <div className="space-y-4 rounded-lg border bg-white p-5 print:border-0 print:p-0">
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <Field label="From"><input type="date" className={inputCls} value={from} max={to || undefined} onChange={(e) => filter(setFrom)(e.target.value)} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={to} min={from || undefined} onChange={(e) => filter(setTo)(e.target.value)} /></Field>
          <Field label="Action">
            <select className={inputCls} value={action} onChange={(e) => filter(setAction)(e.target.value)}>
              <option value="">All actions</option>
              {actions.data?.map((a) => <option key={a.action} value={a.action}>{a.action} ({a.count})</option>)}
            </select>
          </Field>
          <Field label="Search"><input className={inputCls} placeholder="User, action or record" value={q} onChange={(e) => filter(setQ)(e.target.value)} /></Field>
        </div>
        {log.isError && <NoticeBar notice={{ ok: false, text: errText(log.error) }} />}
        {exportError && <div className="print:hidden"><NoticeBar notice={{ ok: false, text: exportError }} /></div>}
        <div className="hidden border-b-2 border-slate-800 pb-2 print:block">
          <div className="text-lg font-bold">Audit Log</div>
          <div className="text-sm">{from || to ? `${from || '…'} – ${to || '…'}` : 'All dates'}{action ? ` · ${action}` : ''} · page {data?.page} of {data?.pages}</div>
        </div>
        {log.isPending && <p className="text-sm text-slate-500">Loading…</p>}
        {data && !data.rows.length && <EmptyState title="Nothing to show" text="No audit entries match these filters." />}
        {data && data.rows.length > 0 && (
          <div className="overflow-x-auto rounded-md border print:overflow-visible print:border-0">
            <table className="w-full min-w-[900px] text-left text-sm print:min-w-0 print:text-[10px]">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 print:bg-white print:text-[9px]">
                <tr>
                  <th className="px-3 py-2.5 font-medium print:px-1">When</th>
                  <th className="px-3 py-2.5 font-medium print:px-1">User</th>
                  <th className="px-3 py-2.5 font-medium print:px-1">Action</th>
                  <th className="px-3 py-2.5 font-medium print:px-1">Record</th>
                  <th className="px-3 py-2.5 font-medium print:px-1">IP</th>
                  <th className="px-3 py-2.5 font-medium print:px-1">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.rows.map((r) => (
                  <tr key={r.id} className="break-inside-avoid align-top">
                    <td className="whitespace-nowrap px-3 py-2 print:px-1">{when(r.createdAt)}</td>
                    <td className="px-3 py-2 print:px-1">{who(r)}{r.user && <div className="text-xs text-slate-500">{pretty(r.user.role)}</div>}</td>
                    <td className="px-3 py-2 font-mono text-xs print:px-1">{r.action}</td>
                    <td className="px-3 py-2 print:px-1">{r.entity ?? '—'}</td>
                    <td className="px-3 py-2 font-mono text-xs print:px-1">{r.ip ?? '—'}</td>
                    <td className="max-w-[420px] px-3 py-2 text-xs text-slate-600 print:px-1">
                      {r.details == null ? '—' : (
                        <button type="button" className="text-left print:pointer-events-none" onClick={() => setOpen(open === r.id ? null : r.id)}>
                          <span className={open === r.id ? 'whitespace-pre-wrap break-all' : 'line-clamp-2 break-all'}>
                            {open === r.id ? JSON.stringify(r.details, null, 2) : detailText(r.details)}
                          </span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.pages > 1 && (
          <div className="flex items-center justify-between text-sm print:hidden">
            <span className="text-slate-500">{data.total.toLocaleString()} entries · page {data.page} of {data.pages}</span>
            <div className="flex gap-2">
              <button className={btnSecondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <button className={btnSecondary} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
