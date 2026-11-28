import { Employee, EMPLOYMENT_LABEL, fmtDay, LEAVE_CATEGORY_LABEL, ROLE_LABEL, shiftLabel } from '@/lib/hr';
import { Badge } from '@/components/ui';

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words font-medium text-slate-800">{value === null || value === undefined || value === '' ? '—' : value}</dd>
    </div>
  );
}

function Section({ title, children, narrow }: { title: string; children: React.ReactNode; narrow?: boolean }) {
  return (
    <section className="rounded-lg border bg-white">
      <h3 className="border-b px-5 py-3 text-sm font-semibold text-slate-700">{title}</h3>
      <dl className={`grid gap-x-6 gap-y-4 p-5 text-sm ${narrow ? 'sm:grid-cols-2 lg:grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>{children}</dl>
    </section>
  );
}

const cap = (v?: string | null) => (v ? v.charAt(0) + v.slice(1).toLowerCase() : null);

/** Read-only view of an employee. Fields the viewer may not see are absent and not shown. */
export function EmployeeDetails({ e }: { e: Employee }) {
  const has = (k: keyof Employee) => k in e;
  return (
    <div className="space-y-5">
      <Section title="Job">
        <Item label="Employee ID" value={<span className="font-mono">{e.employeeId}</span>} />
        <Item label="Role" value={ROLE_LABEL[e.role]} />
        <Item label="Status" value={e.status === 'ACTIVE' ? <Badge tone="green">Active</Badge> : <Badge tone="red">Resigned {fmtDay(e.resignedDate)}</Badge>} />
        <Item label="Department" value={e.department?.name} />
        <Item label="Designation" value={e.designation?.name} />
        <Item label="Reporting superior" value={e.reportsTo ? `${e.reportsTo.user.name} (${e.reportsTo.user.employeeId})` : null} />
        <Item label="Hired date" value={fmtDay(e.hiredDate)} />
        {e.resignReason && <Item label="Resignation reason" value={e.resignReason} />}
      </Section>
      <Section title="Private information">
        <Item label="Gender" value={cap(e.gender)} />
        <Item label="Phone" value={e.phone} />
        {has('dateOfBirth') && <Item label="Date of birth" value={e.dateOfBirth ? fmtDay(e.dateOfBirth) : null} />}
        <Item label="Blood group" value={e.bloodGroup} />
        {has('maritalStatus') && <Item label="Marital status" value={cap(e.maritalStatus)} />}
        {has('nationalId') && <Item label="National ID" value={e.nationalId} />}
        {has('personalEmail') && <Item label="Personal email" value={e.personalEmail} />}
        {has('address') && <Item label="Address" value={e.address} />}
        {has('emergencyContactName') && (
          <Item label="Emergency contact" value={e.emergencyContactName ? `${e.emergencyContactName}${e.emergencyContactPhone ? `, ${e.emergencyContactPhone}` : ''}` : null} />
        )}
      </Section>
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Device access" narrow>
          <Item label="Device user ID" value={<span className="font-mono">{e.deviceUserId}</span>} />
          {has('rfidCard') && <Item label="RFID card" value={e.rfidCard} />}
        </Section>
        <Section title="Attendance settings" narrow>
          <Item label="Shift" value={e.shift ? shiftLabel(e.shift) : null} />
          <Item label="Policy exempt" value={e.policyExempt ? `Yes${e.policyExemptUntil ? `, until ${fmtDay(e.policyExemptUntil)}` : ''}` : 'No'} />
          {e.policyExempt && has('policyExemptReason') && <Item label="Exemption reason" value={e.policyExemptReason} />}
        </Section>
        <Section title="Payroll settings" narrow>
          <Item label="Employment type" value={EMPLOYMENT_LABEL[e.employmentType]} />
          <Item label="Leave category" value={LEAVE_CATEGORY_LABEL[e.leaveCategory]} />
          {e.trialEndDate && <Item label="Trial / probation ends" value={fmtDay(e.trialEndDate)} />}
          {has('salary') && <Item label="Salary" value={e.salary === null || e.salary === undefined ? null : e.salary.toLocaleString(undefined, { minimumFractionDigits: 2 })} />}
        </Section>
      </div>
    </div>
  );
}
