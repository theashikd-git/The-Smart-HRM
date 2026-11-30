# Smart HRM — Tracker

| Date | Module | What was done | Who |
|---|---|---|---|
| 2026-11-18 | Planning | Read proposal; created plan.md, task.md, tracker.md, AGENTS.md, AI_WORKFLOW.md | Claude (for X-Pie) |
| 2026-11-18 | 0 Foundation | PostgreSQL + Prisma schema + demo seed, NestJS JWT login (email for HR/Admin, Employee ID for others), role guard, audit log, change password, Next.js login page + role portal shell | Claude (for X-Pie) |
| 2026-11-18 | 0 Foundation (change) | Removed Docker (compose file, Dockerfiles, .dockerignore); docs updated; README added with Node.js + PostgreSQL setup steps | Claude (for X-Pie) |
| 2026-11-28 | Layout fix | Portal layout rebuilt: aligned sidebar, top bar and content; mobile menu | Claude (for X-Pie) |
| 2026-11-28 | 3 Devices | Device CRUD, test connection, sync punches, push/delete employees, clear templates, sync time, restart, history, auto pull + heartbeat, mock mode; Devices screen; 32 e2e checks | Claude (for X-Pie) |
| 2026-11-28 | Change | Employee IDs numeric (001); safe data migration | Claude (for X-Pie) |
| 2026-11-28 | 1 Org + 2 Employees | Company, departments, designations, shifts, employees (four tabs, temp password, resign/reinstate, device push), My Profile; 45 e2e checks | Claude (for X-Pie) |
| 2026-11-28 | 1-2 Plan alignment | Employment type vs leave category, trial end, exemption reason/until, department head, company time zone/office hours/working days, department shifts, overtime-after; 50 HR e2e checks | Claude (for X-Pie) |
| 2026-11-28 | 4 Government Holidays | Holiday CRUD (single or multi-day, government/company), overlap check, audit log, Holidays screen for all roles (manage: HR/Admin); 24 e2e checks | Claude (for X-Pie) |
| 2026-11-28 | 5 Attendance (part 1) | Daily attendance from punches and shift rules, statuses, overtime, corrections with approval, recalculate, Attendance screen with printable report and monthly CSV; 52 e2e checks | Claude (for X-Pie) |
| 2026-11-28 | 5 Attendance (part 2) | Grace/late policies with versions, coverage and Except list, exemptions, policy absent days linked to arrivals, Policies tab, Policy Absent in reports; 32 e2e checks | Claude (for X-Pie) |
| 2026-11-28 | 6 Leave Management | Leave types and category policy, service-year balances with carry forward, requests and leave on behalf, department approval steps, withdraw/cancel with approval, compensatory and maternity rules, On leave in attendance; 68 e2e checks | Claude (for X-Pie) |
| 2026-11-28 | 7 Duty Roster + Approvals | Week/month roster with staged edits, Random Roster, Assign Multiple, coverage and shift summary; past-date rules with HR approval queue; attendance follows the roster; My Calendar; 42 e2e checks | Claude (for X-Pie) |
| 2026-11-29 | 3 Devices: real hardware | Own ZKTeco TCP driver (timeouts, comm key, chunked log read, readable errors), real mode default and mock opt-in, ID matching ignores leading zeros, relink of earlier unmatched punches, safe enrolment that keeps existing slots/fingerprints, `device:probe` script, Real/Mock badge and banner; 26 driver + 17 real-mode e2e checks against a simulated terminal | Claude (for X-Pie) |
| 2026-11-30 | 8 Dashboard | Role-scoped dashboard API (overview, analytics, my dashboard) and one dashboard per portal: HR/Admin, Director (read-only oversight), Manager/Supervisor (team), Employee (self); charts in plain SVG, no new packages; 21 e2e checks | Claude (for X-Pie) |
| 2026-11-30 | Dashboard spacing fix | Wider content area and tighter padding in the portal shell; charts redraw at their real width | Ashik Dewan (X-Pie team) |
| 2026-11-30 | Change: automatic employee logins | Adding an employee creates the login with the Employee ID as username and first password; forced password change at first sign-in, enforced in the backend; new password cannot be the Employee ID | Claude (for X-Pie) |
| 2026-11-30 | Change: Users & Roles | /users API and Users & Roles screen: create HR/Admin accounts (new or linked to an employee), Director/Manager/Supervisor/Employee via Add employee with role preselected, edit role/status, reset password; Admin-only rules for Admin accounts; audited | Claude (for X-Pie) |
| 2026-11-30 | Docs | USER_CREATION.md: how users are created in this codebase (login kinds, create paths, first-login rule, key files, recipe for a new role) | Claude (for X-Pie) |
| 2026-11-30 | Change: Import from device | Device users with no HRM employee (e.g. 131) could not sign in; added Import from device (creates employee + login, first password = Employee ID, links earlier punches, no device writes) and leading-zero tolerant employee login | Claude (for X-Pie) |
