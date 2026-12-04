'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Department } from '@/lib/hr';
import { Balances, LeaveRequest, LeaveStatus, statusLabel } from '@/lib/leave';
import { LeaveForm } from '@/components/leave/LeaveForm';
import { RequestTable } from '@/components/leave/RequestTable';
import { LeavePolicyTab, WorkflowsTab } from '@/components/leave/LeaveSetup';
import { btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Notice, NoticeBar, PageHeader, Tabs } from '@/components/ui';

type Tab = 'mine' | 'approvals' | 'requests' | 'policy' | 'workflows';

export default function LeavePage() {
  const { token, user } = useAuth();
  const role = user?.role;
  const isStaff = role === 'HR' || role === 'ADMIN';
  const hasProfile = !isStaff; // HR/Admin accounts sign in by email and have no employee profile
  const { can } = usePermissions();
  const canApprove = role !== 'EMPLOYEE';
  const canFileForOthers = isStaff || role === 'MANAGER' || role === 'SUPERVISOR';
  const seesRequests = role !== 'EMPLOYEE';
  const qc = useQueryClient();

  const tabs: { id: Tab; label: string }[] = [];
  if (hasProfile) tabs.push({ id: 'mine', label: 'My Leave' });
  if (canApprove) tabs.push({ id: 'approvals', label: 'Approvals' });
  if (seesRequests) tabs.push({ id: 'requests', label: isStaff || role === 'DIRECTOR' ? 'All Requests' : 'Team Requests' });
  if (can('leave.setup.view')) tabs.push({ id: 'policy', label: 'Leave Policy' }, { id: 'workflows', label: 'Leave Workflows' });
  const [tab, setTab] = useState<Tab>(tabs[0]?.id ?? 'mine');
  const [notice, setNotice] = useState<Notice>(null);
  const [form, setForm] = useState<'self' | 'behalf' | null>(null);

  const refresh = (msg: string) => {
    setNotice({ ok: true, text: msg });
    qc.invalidateQueries({ queryKey: ['leave-requests'] });
    qc.invalidateQueries({ queryKey: ['leave-balances'] });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={role === 'EMPLOYEE' ? 'My Leave' : 'Leave'}
        text="Requests go through the department's approval steps. Weekly off days and holidays inside a request are not counted."
        actions={
          <>
            {canFileForOthers && <button className={btnSecondary} onClick={() => setForm('behalf')}>Leave on behalf</button>}
            {hasProfile && <button className={btnPrimary} onClick={() => setForm('self')}>+ Request leave</button>}
          </>
        }
      />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}
      <div className="rounded-lg border bg-white">
        <div className="px-3"><Tabs tabs={tabs} value={tab} onChange={(t) => { setTab(t); setNotice(null); }} /></div>
        <div className="p-5">
          {tab === 'mine' && <MyLeave token={token!} onDone={refresh} />}
          {tab === 'approvals' && <Approvals token={token!} onDone={refresh} />}
          {tab === 'requests' && <AllRequests token={token!} canCancel={can('leave.cancel')} onDone={refresh} />}
          {tab === 'policy' && <LeavePolicyTab token={token!} canManage={can('leave.setup.manage')} onNotice={setNotice} />}
          {tab === 'workflows' && <WorkflowsTab token={token!} canManage={can('leave.setup.manage')} onNotice={setNotice} />}
        </div>
      </div>
      {form && (
        <LeaveForm token={token!} onBehalf={form === 'behalf'} selfUserId={user!.id} onClose={() => setForm(null)}
          onSaved={(r) => { setForm(null); refresh(r.chain[0]?.name ? `Leave request sent to ${r.chain[0].name}.` : 'Leave request sent.'); }} />
      )}
    </div>
  );
}

function MyLeave({ token, onDone }: { token: string; onDone: (m: string) => void }) {
  const bal = useQuery({ queryKey: ['leave-balances', 'me'], queryFn: () => api<Balances>('/leave/balances', { token }) });
  const reqs = useQuery({ queryKey: ['leave-requests', 'mine'], queryFn: () => api<LeaveRequest[]>('/leave/requests?scope=mine', { token }) });
  const types = (bal.data?.types ?? []).filter((t) => t.eligible);
  return (
    <div className="space-y-5">
      {bal.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(bal.error) }} />
      ) : bal.data && (
        <section>
          <p className="mb-2 text-sm text-slate-600">Service year {bal.data.periodStart} to {bal.data.periodEnd}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {types.map((t) => (
              <div key={t.leaveType.id} className="rounded-lg border p-4">
                <div className="text-sm font-medium text-slate-600">{t.leaveType.name}</div>
                {t.available === null ? (
                  <div className="mt-1 text-sm text-slate-500">{t.leaveType.kind === 'COMPENSATORY' ? 'For overtime days' : 'No balance needed'}{t.used ? ` · ${t.used} used` : ''}</div>
                ) : (
                  <>
                    <div className="mt-1 text-2xl font-semibold">{t.available}<span className="text-sm font-normal text-slate-500"> / {t.entitled + t.carried} days left</span></div>
                    <div className="mt-1 text-xs text-slate-500">{t.used} used{t.pending ? ` · ${t.pending} waiting` : ''}{t.carried ? ` · ${t.carried} carried over` : ''}</div>
                  </>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      <section>
        <h3 className="mb-2 font-semibold">My requests</h3>
        {reqs.isError ? <NoticeBar notice={{ ok: false, text: errText(reqs.error) }} />
          : reqs.isPending ? <p className="text-sm text-slate-500">Loading…</p>
          : !reqs.data.length ? <EmptyState title="No leave requests yet" text="Use “Request leave” to ask for time off." />
          : <RequestTable token={token} rows={reqs.data} showEmployee={false} mine onDone={onDone} />}
      </section>
    </div>
  );
}

function Approvals({ token, onDone }: { token: string; onDone: (m: string) => void }) {
  const q = useQuery({ queryKey: ['leave-requests', 'approvals'], queryFn: () => api<LeaveRequest[]>('/leave/requests?scope=approvals', { token }) });
  if (q.isError) return <NoticeBar notice={{ ok: false, text: errText(q.error) }} />;
  if (q.isPending) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!q.data.length) return <EmptyState title="Nothing waiting for you" text="Leave requests and cancellations where you are the approver appear here." />;
  return <RequestTable token={token} rows={q.data} showEmployee onDone={onDone} />;
}

function AllRequests({ token, canCancel, onDone }: { token: string; canCancel: boolean; onDone: (m: string) => void }) {
  const [status, setStatus] = useState<LeaveStatus | ''>('');
  const [departmentId, setDepartmentId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }) });
  const params = new URLSearchParams({ scope: 'team' });
  if (status) params.set('status', status);
  if (departmentId) params.set('departmentId', departmentId);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const q = useQuery({ queryKey: ['leave-requests', params.toString()], queryFn: () => api<LeaveRequest[]>(`/leave/requests?${params}`, { token }) });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Status" className="w-40">
          <select value={status} onChange={(e) => setStatus(e.target.value as LeaveStatus | '')} className={inputCls}>
            <option value="">All</option>
            {(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as LeaveStatus[]).map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
        </Field>
        <Field label="Department" className="w-48">
          <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputCls}>
            <option value="">All departments</option>
            {(Array.isArray(depts.data) ? depts.data : []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="From" className="w-40"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></Field>
        <Field label="To" className="w-40"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} /></Field>
      </div>
      {q.isError ? <NoticeBar notice={{ ok: false, text: errText(q.error) }} />
        : q.isPending ? <p className="text-sm text-slate-500">Loading…</p>
        : !q.data.length ? <EmptyState title="No requests" text="No leave requests match these filters." />
        : <RequestTable token={token} rows={q.data} showEmployee canCancel={canCancel} onDone={onDone} />}
    </div>
  );
}
