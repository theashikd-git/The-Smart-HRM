'use client';
import { AuthUser } from '@/lib/api';
import { greeting, Overview, useAnalytics, useMyDashboard, useOverview } from '@/lib/dashboard';
import { Badge, errText, NoticeBar } from '@/components/ui';
import { clock } from '@/lib/attendance';
import { CoverageCard, GrowthCard, HeadcountCard, LeaveUseCard, MonthlyTrendCard, PunctualityCard } from './analytics';
import { BalancesCard, HolidaysCard, MonthTiles, RequestsCard, TodayCard, WeekStrip } from './personal';
import {
  ActivityCard, Card, DepartmentTable, DevicesCard, Empty, Greeting, LateList, LeaveList, Loading, PendingCard, PersonCell, PunchFeed,
  QuickAction, StatTile, StatusBadge, TodaySplit, TodayTiles, TrendCard,
} from './widgets';

function Failed({ error }: { error: unknown }) {
  return <NoticeBar notice={{ ok: false, text: `Could not load the dashboard: ${errText(error)}` }} />;
}

function SectionTitle({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <div className="pt-2">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{children}</h3>
      {sub && <p className="text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

function DevicesTile({ o }: { o: Overview }) {
  const list = o.devices ?? [];
  const online = list.filter((d) => d.status === 'ONLINE').length;
  const tone = !list.length ? 'slate' : online === list.length ? 'green' : online ? 'amber' : 'red';
  return <StatTile label="Devices online" value={`${online}/${list.length}`} tone={tone} hint={list.length ? list.filter((d) => d.status !== 'ONLINE').map((d) => d.name).join(', ') || 'All connected' : 'No device added'} href="/devices" />;
}

// ------------------------------------------------------------------ HR / Admin

/** HR and Admin: run the day (today, approvals, devices, activity) plus workforce insights. */
export function AdminDashboard({ user }: { user: AuthUser }) {
  const ov = useOverview();
  const an = useAnalytics();
  if (ov.isLoading) return <Loading />;
  if (ov.isError) return <Failed error={ov.error} />;
  const o = ov.data!;
  return (
    <div className="space-y-5">
      <Greeting
        hello={greeting(o.timeZone)}
        name={user.name}
        today={o.today}
        sub={o.company}
        actions={
          <>
            <QuickAction href="/employees/new">+ Add employee</QuickAction>
            <QuickAction href="/roster">Duty roster</QuickAction>
            <QuickAction href="/roster/approvals">Roster approvals</QuickAction>
            <QuickAction href="/holidays">Holidays</QuickAction>
            <QuickAction href="/attendance">Attendance</QuickAction>
          </>
        }
      />
      <TodayTiles o={o} extra={<DevicesTile o={o} />} />
      <div className="grid gap-4 lg:grid-cols-2">
        <LateList o={o} wide />
        <LeaveList title="On leave today" subtitle="Approved leave covering today" rows={o.onLeaveToday} wide empty="Nobody is on leave today." />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <TrendCard o={o} className="xl:col-span-2" />
        <TodaySplit o={o} />
      </div>
      <DepartmentTable o={o} />
      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        <PendingCard o={o} />
        <DevicesCard o={o} />
        <ActivityCard o={o} />
      </div>

      <SectionTitle sub="Growth, headcount, coverage, leave use and punctuality">Workforce insights</SectionTitle>
      {an.isLoading ? <Loading /> : an.isError ? <Failed error={an.error} /> : (
        <>
          <div className="grid gap-4 xl:grid-cols-3">
            <GrowthCard a={an.data!} className="xl:col-span-2" />
            <HeadcountCard a={an.data!} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <CoverageCard a={an.data!} />
            <LeaveUseCard a={an.data!} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <MonthlyTrendCard a={an.data!} />
            <PunctualityCard a={an.data!} />
          </div>
        </>
      )}
      <PunchFeed o={o} />
    </div>
  );
}

// -------------------------------------------------------------------- Director

/** Director: read-only, hospital-wide oversight. No actions, only the picture. */
export function DirectorDashboard({ user }: { user: AuthUser }) {
  const ov = useOverview();
  const an = useAnalytics();
  if (ov.isLoading) return <Loading />;
  if (ov.isError) return <Failed error={ov.error} />;
  const o = ov.data!;
  const a = an.data;
  return (
    <div className="space-y-5">
      <Greeting
        hello={greeting(o.timeZone)}
        name={user.name}
        today={o.today}
        sub={`${o.company} · hospital overview`}
        actions={<Badge>Read-only</Badge>}
      />
      <TodayTiles o={o} extra={<DevicesTile o={o} />} />
      {an.isError && <Failed error={an.error} />}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">{a ? <CoverageCard a={a} /> : <Loading />}</div>
        <TodaySplit o={o} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <TrendCard o={o} />
        {a && <MonthlyTrendCard a={a} />}
      </div>
      <DepartmentTable o={o} />
      {a && (
        <>
          <SectionTitle sub="Where attention is needed">Punctuality and leave</SectionTitle>
          <div className="grid gap-4 lg:grid-cols-2">
            <PunctualityCard a={a} />
            <LeaveUseCard a={a} />
          </div>
          <SectionTitle sub="Last 12 months">Workforce</SectionTitle>
          <div className="grid gap-4 xl:grid-cols-3">
            <GrowthCard a={a} className="xl:col-span-2" />
            <HeadcountCard a={a} />
          </div>
        </>
      )}
      <SectionTitle>Today in detail</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <LateList o={o} wide />
        <LeaveList title="On leave today" rows={o.onLeaveToday} wide empty="Nobody is on leave today." />
      </div>
      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        <PendingCard o={o} readOnly />
        <DevicesCard o={o} />
        <LeaveList title="Upcoming leave" subtitle="Approved, next 30 days" rows={o.upcomingLeave} wide empty="No approved leave coming up." />
      </div>
    </div>
  );
}

// ------------------------------------------------------------ Manager / Supervisor

function TeamToday({ o }: { o: Overview }) {
  const team = o.team ?? [];
  const order = (s: string | null) => (s === 'ABSENT' ? 0 : s === 'LATE' ? 1 : s === null ? 2 : 3);
  const rows = [...team].sort((a, b) => order(a.status) - order(b.status) || a.name.localeCompare(b.name));
  return (
    <Card title="My team today" subtitle={`${team.length} people · absent and late first`} bodyClass="max-h-[26rem] overflow-y-auto p-0">
      {rows.length === 0 ? <Empty>No one in your department yet.</Empty> : (
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2 font-medium">Employee</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">In</th>
              <th className="px-4 py-2 text-right font-medium">Out</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-2"><PersonCell name={r.name} employeeId={r.employeeId} sub={r.shift ?? r.designation} /></td>
                <td className="px-3 py-2"><StatusBadge status={r.status} /></td>
                <td className="px-3 py-2 text-right tabular-nums">{clock(r.checkIn, o.timeZone)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{clock(r.checkOut, o.timeZone)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/** Manager and Supervisor: their department today, what waits for them, and their own week. */
export function ManagerDashboard({ user }: { user: AuthUser }) {
  const ov = useOverview();
  const me = useMyDashboard();
  if (ov.isLoading) return <Loading />;
  if (ov.isError) return <Failed error={ov.error} />;
  const o = ov.data!;
  const dept = o.departments.find((d) => d.id !== null)?.name;
  return (
    <div className="space-y-5">
      <Greeting
        hello={greeting(o.timeZone)}
        name={user.name}
        today={o.today}
        sub={dept ? `${dept} department` : undefined}
        actions={
          <>
            <QuickAction href="/roster">Duty roster</QuickAction>
            <QuickAction href="/leave">Leave &amp; approvals</QuickAction>
            <QuickAction href="/attendance">Team attendance</QuickAction>
          </>
        }
      />
      <TodayTiles o={o} />
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><TeamToday o={o} /></div>
        <div className="space-y-4">
          <PendingCard o={o} />
          {me.data?.profile && <WeekStrip m={me.data} />}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <LateList o={o} wide={false} />
        <LeaveList title="On leave today" rows={o.onLeaveToday} wide={false} empty="Nobody in your team is on leave today." />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <TrendCard o={o} className="xl:col-span-2" />
        <LeaveList title="Team leave coming up" subtitle="Approved, next 30 days" rows={o.upcomingLeave} wide={false} empty="No approved leave coming up." />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <PunchFeed o={o} />
        {me.data?.profile && <BalancesCard m={me.data} />}
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- Employee

/** Employee: my day, my month, my leave, my coming week. */
export function EmployeeDashboard({ user }: { user: AuthUser }) {
  const q = useMyDashboard();
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Failed error={q.error} />;
  const m = q.data!;
  if (!m.profile) return <Empty>Your account has no employee profile yet. Ask HR to complete it.</Empty>;
  return (
    <div className="space-y-5">
      <Greeting
        hello={greeting(m.timeZone)}
        name={user.name}
        today={m.today}
        sub={[m.profile.designation, m.profile.department].filter(Boolean).join(', ') || undefined}
        actions={
          <>
            <QuickAction href="/leave">+ Request leave</QuickAction>
            <QuickAction href="/attendance">My attendance</QuickAction>
            <QuickAction href="/roster">My calendar</QuickAction>
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><TodayCard m={m} /></div>
        <HolidaysCard m={m} />
      </div>
      <MonthTiles m={m} />
      <WeekStrip m={m} />
      <div className="grid gap-4 lg:grid-cols-2">
        <BalancesCard m={m} />
        <RequestsCard m={m} />
      </div>
    </div>
  );
}
