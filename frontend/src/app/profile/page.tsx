'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { Employee } from '@/lib/hr';
import { EmployeeDetails } from '@/components/employees/EmployeeDetails';
import { EmptyState, errText, NoticeBar, PageHeader } from '@/components/ui';

export default function ProfilePage() {
  const { token } = useAuth();
  const q = useQuery({ queryKey: ['employee', 'me'], queryFn: () => api<Employee>('/employees/me', { token }), enabled: !!token, retry: false });
  if (q.isError) {
    const msg = errText(q.error);
    return msg.includes('No employee profile') ? <EmptyState title="No employee profile" text="This account has no employee record." /> : <NoticeBar notice={{ ok: false, text: msg }} />;
  }
  if (!q.data) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-5">
      <PageHeader title="My profile" text="Ask HR to correct anything that is wrong." />
      <EmployeeDetails e={q.data} />
    </div>
  );
}
