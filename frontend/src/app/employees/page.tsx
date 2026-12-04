'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Department, Employee, LEAVE_CATEGORY_LABEL, ROLE_LABEL } from '@/lib/hr';
import { Badge, btnPrimary, EmptyState, errText, inputCls, NoticeBar, PageHeader } from '@/components/ui';

type Status = 'ACTIVE' | 'RESIGNED' | 'ALL';

export default function EmployeesPage() {
  const router = useRouter();
  const { token, user } = useAuth();
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('');
  const [status, setStatus] = useState<Status>('ACTIVE');
  const { can } = usePermissions();
  const canManage = can('employees.create');
  const team = user?.role === 'MANAGER' || user?.role === 'SUPERVISOR';

  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }), enabled: !!token });
  const qs = new URLSearchParams({ status, ...(dept ? { departmentId: dept } : {}), ...(search.trim() ? { search: search.trim() } : {}) });
  const list = useQuery({
    queryKey: ['employees', status, dept, search.trim()],
    queryFn: () => api<Employee[]>(`/employees?${qs}`, { token }),
    enabled: !!token,
  });
  const rows = Array.isArray(list.data) ? list.data : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title={team ? 'My team' : 'Employees'}
        text={team ? 'Employees in your department.' : 'Every employee record: department, designation, shift, device access and payroll details.'}
        actions={canManage && <Link href="/employees/new" className={btnPrimary}>+ Add employee</Link>}
      />

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, Employee ID or phone"
          className={`${inputCls} mt-0 w-full sm:w-72`}
          aria-label="Search employees"
        />
        {!team && (
          <select value={dept} onChange={(e) => setDept(e.target.value)} className={`${inputCls} mt-0 w-full sm:w-56`} aria-label="Department">
            <option value="">All departments</option>
            {(depts.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        )}
        <div className="inline-flex rounded-md border bg-white p-0.5 text-sm" role="group" aria-label="Status">
          {(['ACTIVE', 'RESIGNED', 'ALL'] as Status[]).map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={`rounded px-3 py-1.5 ${status === s ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {{ ACTIVE: 'Active', RESIGNED: 'Resigned', ALL: 'All' }[s]}
            </button>
          ))}
        </div>
      </div>

      {list.isError ? (
        <NoticeBar notice={{ ok: false, text: `Could not load employees: ${errText(list.error)}` }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading employees…</p>
      ) : rows.length === 0 ? (
        <EmptyState
          title={search || dept || status !== 'ACTIVE' ? 'No matching employees' : 'No employees yet'}
          text={canManage ? 'Add employees with their department, designation and shift. They sign in with their Employee ID.' : 'Nothing to show here.'}
          action={canManage && !search && !dept ? <Link href="/employees/new" className={btnPrimary}>+ Add employee</Link> : undefined}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">ID</th>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Department</th>
                <th className="px-4 py-3 font-medium">Designation</th>
                <th className="px-4 py-3 font-medium">Shift</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((e) => (
                <tr key={e.id} onClick={() => router.push(`/employees/${e.id}`)} className="cursor-pointer hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs">{e.employeeId}</td>
                  <td className="px-4 py-3">
                    <Link href={`/employees/${e.id}`} className="font-medium text-slate-900 hover:text-brand-700" onClick={(ev) => ev.stopPropagation()}>
                      {e.name}
                    </Link>
                    <div className="text-xs text-slate-500">{ROLE_LABEL[e.role]}</div>
                  </td>
                  <td className="px-4 py-3">{e.department?.name ?? '—'}</td>
                  <td className="px-4 py-3">{e.designation?.name ?? '—'}</td>
                  <td className="px-4 py-3">{e.shift?.name ?? '—'}</td>
                  <td className="px-4 py-3">{LEAVE_CATEGORY_LABEL[e.leaveCategory].split(' ')[0]}</td>
                  <td className="px-4 py-3">
                    {e.status === 'ACTIVE' ? <Badge tone="green">Active</Badge> : <Badge tone="red">Resigned</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && <p className="text-xs text-slate-500">{rows.length} employee(s)</p>}
    </div>
  );
}
