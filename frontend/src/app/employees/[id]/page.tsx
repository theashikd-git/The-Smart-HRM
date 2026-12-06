'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Employee } from '@/lib/hr';
import { EmployeeForm } from '@/components/employees/EmployeeForm';
import { EmployeeDetails } from '@/components/employees/EmployeeDetails';
import { TempPassword } from '@/components/employees/TempPassword';
import { btnDanger, btnPrimary, btnSecondary, errText, Field, inputCls, Modal, Notice, NoticeBar, PageHeader } from '@/components/ui';

export default function EmployeePage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { token, user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [resigning, setResigning] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [temp, setTemp] = useState<string | null>(null);
  const { can } = usePermissions();
  const canEdit = can('employees.edit');

  const q = useQuery({ queryKey: ['employee', id], queryFn: () => api<Employee>(`/employees/${id}`, { token }), enabled: !!token });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['employee', id] });
    qc.invalidateQueries({ queryKey: ['employees'] });
  };
  const act = useMutation({
    mutationFn: (path: string) => api<{ message: string; temporaryPassword?: string }>(`/employees/${id}/${path}`, { token, method: 'POST' }),
    onSuccess: (r) => {
      setNotice({ ok: true, text: r.message });
      if (r.temporaryPassword) setTemp(r.temporaryPassword);
      refresh();
    },
    onError: (e) => setNotice({ ok: false, text: errText(e) }),
  });

  if (q.isError) return <NoticeBar notice={{ ok: false, text: `Could not load the employee: ${errText(q.error)}` }} />;
  if (!q.data) return <p className="text-sm text-slate-500">Loading…</p>;
  const e = q.data;
  // each button follows its own permission; nobody resets or resigns themselves, and only an
  // Administrator changes an Administrator (the backend enforces the same rules)
  const self = e.userId === user?.id;
  const protectedAdmin = e.role === 'ADMIN' && user?.role !== 'ADMIN';
  const canReset = can('employees.resetPassword') && !self && !protectedAdmin;
  const canResign = can('employees.resign') && !self && !protectedAdmin;
  const canManage = (canEdit && !protectedAdmin) || canReset || canResign;

  if (editing) {
    return (
      <div className="space-y-5">
        <PageHeader title={`Edit ${e.name}`} />
        <EmployeeForm
          token={token!}
          employee={e}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setNotice({ ok: true, text: 'Changes saved.' });
            refresh();
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Link href="/employees" className="text-sm text-slate-500 hover:text-slate-800">← Employees</Link>
      <PageHeader
        title={e.name}
        text={[e.designation?.name, e.department?.name].filter(Boolean).join(' · ') || undefined}
        actions={
          canManage && (
            <>
              {canEdit && !protectedAdmin && <button className={btnPrimary} onClick={() => setEditing(true)}>Edit</button>}
              {canReset && (
                <button
                  className={btnSecondary}
                  disabled={act.isPending}
                  onClick={() => window.confirm(`Give ${e.name} a new temporary password?`) && act.mutate('reset-password')}
                >
                  Reset password
                </button>
              )}
              {canResign && (e.status === 'ACTIVE' ? (
                <button className={btnDanger} onClick={() => setResigning(true)}>Resign</button>
              ) : (
                <button className={btnSecondary} disabled={act.isPending} onClick={() => act.mutate('reactivate')}>Reinstate</button>
              ))}
            </>
          )
        }
      />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}
      {temp && <TempPassword name={e.name} employeeId={e.employeeId} password={temp} />}
      <EmployeeDetails e={e} />
      {resigning && (
        <ResignDialog
          token={token!}
          employee={e}
          onClose={() => setResigning(false)}
          onDone={(msg) => {
            setResigning(false);
            setNotice({ ok: true, text: msg });
            refresh();
          }}
        />
      )}
    </div>
  );
}

function ResignDialog({ token, employee, onClose, onDone }: { token: string; employee: Employee; onClose: () => void; onDone: (m: string) => void }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ message: string }>(`/employees/${employee.id}/resign`, { token, body: { resignedDate: date, reason: reason || undefined } });
      onDone(r.message);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={`Resign ${employee.name}`} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <p className="text-sm text-slate-600">Their login is turned off and they are removed from the devices. Records are kept, and you can reinstate them later.</p>
        <Field label="Last working date">
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Reason (optional)">
          <input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
        </Field>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnDanger} disabled={busy}>{busy ? 'Saving…' : 'Mark as resigned'}</button>
        </div>
      </form>
    </Modal>
  );
}
