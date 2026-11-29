'use client';
import { useAuth } from '@/store/auth';
import { ChangePassword } from '@/components/ChangePassword';
import { AdminDashboard, DirectorDashboard, EmployeeDashboard, ManagerDashboard } from '@/components/dashboard/Dashboards';

/** One dashboard per portal; the backend limits every figure to what the role may see. */
export default function Dashboard() {
  const { token, user } = useAuth();
  if (!token || !user) return null;
  const view =
    user.role === 'ADMIN' || user.role === 'HR' ? <AdminDashboard user={user} />
    : user.role === 'DIRECTOR' ? <DirectorDashboard user={user} />
    : user.role === 'MANAGER' || user.role === 'SUPERVISOR' ? <ManagerDashboard user={user} />
    : <EmployeeDashboard user={user} />;
  return (
    <div className="space-y-5">
      {view}
      <ChangePassword token={token} />
    </div>
  );
}
