'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, Role } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Employee } from '@/lib/hr';
import { EmployeeForm } from '@/components/employees/EmployeeForm';
import { TempPassword } from '@/components/employees/TempPassword';
import { btnPrimary, btnSecondary, EmptyState, PageHeader } from '@/components/ui';

export default function NewEmployeeRoute() {
  return (
    <Suspense>
      <NewEmployeePage />
    </Suspense>
  );
}

function NewEmployeePage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { token, user } = useAuth();
  const [done, setDone] = useState<{ employee: Employee; temporaryPassword?: string } | null>(null);
  const [formKey, setFormKey] = useState(0);
  // Users > Add user sends ?role=DIRECTOR (etc.) to start with that role
  const roleParam = useSearchParams().get('role');
  const presetRole = (['EMPLOYEE', 'SUPERVISOR', 'MANAGER', 'DIRECTOR'] as Role[]).find((x) => x === roleParam);
  const { can } = usePermissions();
  const canManage = can('employees.create');
  const next = useQuery({
    queryKey: ['employees', 'next-id', formKey],
    queryFn: () => api<{ employeeId: string }>('/employees/next-id', { token }),
    enabled: canManage,
    gcTime: 0,
  });

  if (!canManage) return <EmptyState title="No access" text="Only HR and Administrators add employees." />;

  if (done) {
    return (
      <div className="space-y-5">
        <PageHeader title="Employee added" text={`${done.employee.name} (${done.employee.employeeId}) was added and is being sent to the active devices.`} />
        {done.temporaryPassword && <TempPassword name={done.employee.name} employeeId={done.employee.employeeId} password={done.temporaryPassword} />}
        <div className="flex flex-wrap gap-2">
          <button className={btnPrimary} onClick={() => router.push(`/employees/${done.employee.id}`)}>View employee</button>
          <button className={btnSecondary} onClick={() => { setDone(null); setFormKey((k) => k + 1); }}>Add another</button>
          <button className={btnSecondary} onClick={() => router.push('/employees')}>Back to list</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Add employee" text="A login is created automatically: the username and first password are both the Employee ID, and they must set their own password at first sign-in." />
      {next.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <EmployeeForm
          key={formKey}
          token={token!}
          nextId={next.data?.employeeId}
          presetRole={presetRole}
          onCancel={() => router.push('/employees')}
          onSaved={(r) => {
            qc.invalidateQueries({ queryKey: ['employees'] });
            setDone(r);
            window.scrollTo({ top: 0 });
          }}
        />
      )}
    </div>
  );
}
