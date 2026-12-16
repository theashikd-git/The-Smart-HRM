# Smart HRM — Tasks

Per module, tasks are grouped Database → Backend → Frontend → Roles. Tasks are added here when the module's build starts. Tick `[x]` when done.

## Module 0 — Foundation
**Database**
- [x] PostgreSQL setup via local install (`.env` + Prisma migrations), no Docker
- [x] Prisma schema: `User` (role enum, employee ID, email, password hash), `AuditLog`
- [x] Initial migration and demo-user seed (6 users; since 2026-12-06 only with SEED_DEMO=1)
- [x] Demo users turned off on the live server (`npm run demo:remove`), seed no longer creates them by default

**Backend**
- [x] NestJS app (global `/api` prefix, validation, CORS, health check)
- [x] JWT login: email + password for HR/Admin, Employee ID + password for everyone else
- [x] Global JWT guard and `@Roles()` role guard (enforced on the backend)
- [x] Audit log service (LOGIN, LOGIN_FAILED, PASSWORD_CHANGED)
- [x] `GET /auth/me`, `POST /auth/change-password`
- [x] e2e check script (19 checks)

**Frontend**
- [x] Next.js 14 + Tailwind + React Query + Zustand
- [x] Login page: logo left, form right, Employee Login / Administrator Login tabs
- [x] Auth store with session persistence, logout

**Roles**
- [x] Roles: Employee, Supervisor, Manager, HR, Admin, Director
- [x] Role-specific portal shell (navigation per role) with change password
- [x] Per-role module screens (added by Modules 1-8; menus follow Roles & Permissions since 2026-12-02)

## Change request — Remove Docker (owner request, 2026-11-18)
- [x] Delete docker-compose.yml, backend/frontend Dockerfiles and .dockerignore files
- [x] Replace root `.env.example` with `backend/.env.example` and `frontend/.env.local.example`
- [x] Remove Docker from plan.md, task.md, tracker.md wording and AGENTS.md (rule: no Docker)
- [x] Write README: create database, set up .env, run backend, run frontend, seed demo users

## Module 3 — Devices (owner request, 2026-11-28, built before Org Structure/Employees)
**Database**
- [x] `Device`, `DevicePunch` (no duplicate punches), `DeviceLog` (sync history / activity); migration `20261128120000_devices`

**Backend**
- [x] `ZktecoClient` interface; real ZKTeco TCP driver (default, comm key, clear errors) and mock driver (opt-in); `DEVICE_MODE=real|mock`
- [x] Per-device command queue; device failures return `success: false` and never break the API
- [x] Add / edit / remove device, status, test connection + device info, sync time, restart
- [x] Sync from Device (pull punches, linked to employees by Employee ID); automatic pull timer and heartbeat
- [x] Push one employee, bulk sync all, delete from device, clear fingerprint templates
- [x] Sync history, recent punches, audit log entries (`DEVICE_*`)
- [x] e2e device checks (32) in mock mode
- [x] Verify the real driver on a physical uFace 800 Plus (real mode in use with the hospital terminal since 2026-11-30: punches pulled, employees pushed, device users imported)

**Frontend**
- [x] Portal layout fixed: sidebar + top bar aligned, mobile menu
- [x] Devices screen: list with status, add/edit form, actions, employees on device, punches, sync history

**Roles**
- [x] HR/Admin manage devices; removal Admin only; Director read-only; others no access (enforced in backend)

## Change request: numeric Employee IDs (owner request, 2026-11-28)
- [x] Employee IDs are numbers only (001, 002, ...); data migration renames EMP001 -> 001 without a reset
- [x] Login, seed, tests and README updated

## Modules 1-2: Organization, Shifts, Employees (2026-11-28)
**Database**
- [x] `Company`, `Department`, `Designation` (shared, many-to-many with departments), `Shift` (fixed/flexible), `Employee` profile linked to `User`, `User.mustChangePassword`; migration `20261128140000_organization_shifts_employees` (creates profiles for existing Employee ID logins)

**Backend**
- [x] Company profile (Admin edits), departments and designations CRUD with old/new values in the audit log
- [x] Shifts CRUD: fixed (overnight ok) and flexible, grace, break, weekly off days; type changes audited
- [x] Employees: add (next numeric ID, temporary password), edit, view, list with search/department/status, resign and reinstate, reset password
- [x] First sign-in must change the temporary password (enforced in the backend)
- [x] New/changed employees pushed to active devices automatically; resigned ones removed; punches matched by device user ID
- [x] e2e checks (45)

**Frontend**
- [x] Organization (Departments, Designations, Company), Shifts, Employees list/add/edit/view with the four form tabs, My Profile, forced password change

**Plan 3.2-3.4 alignment (2026-11-28)**
- [x] Employment type (full time/part time/contract/intern) separate from leave category (permanent/provision/contractual/trial); trial end date; policy exemption with until date and reason; migration `20261128150000_employee_fields_org_settings` keeps old values as leave category
- [x] Department head; company code, time zone, office hours, working days
- [x] Department-specific shifts (only for people in that department), overtime-after setting, flexible shifts have no grace
- [x] Designation names unique ignoring case; unlinking a designation from a department keeps current holders; e2e checks now 50

**Roles**
- [x] HR/Admin manage; Director read-only (no salary); Manager/Supervisor see own department (Supervisor never sees a Manager); Employee sees own profile

## Module 4: Government Holidays (2026-11-28)
- [x] `Holiday` (government or company, one day or a range up to 31 days); migration `20261128160000_holidays`
- [x] Add, edit, delete (HR/Admin) with audit log; overlapping dates rejected; every signed-in user can view
- [x] `HolidaysService.datesBetween()` ready for Attendance and Dashboard to show Holiday instead of Absent
- [x] Holidays screen with year switcher, next holiday, read-only for other roles
- [x] e2e checks (24)

## Module 5: Attendance, part 1 (2026-11-28)
- [x] `Attendance` (one record per employee per day) and `AttendanceCorrection`; migration `20261128170000_attendance`
- [x] Punches processed with the shift rules (or company office hours): Present, Grace, Late, Absent, Half day, Short hours, Holiday, Holiday duty, Weekly off; late, early-out, overtime and worked minutes; overnight shifts; missing punch
- [x] Processing after every device sync, after holiday changes, on a timer (ATTENDANCE_PROCESS_MINUTES) and with Recalculate (HR/Admin); corrected days are never overwritten
- [x] Manual punches and status corrections: HR/Admin apply at once; Manager/Supervisor send to HR for approve/reject; audit log
- [x] Attendance screen: Report (A4 PDF with letterhead: Print and Download PDF), Monthly (CSV), Late, Absent, Overtime, Corrections; day details with raw punches; My/Team Attendance scoped by role
- [x] e2e checks (52)
- [x] Part 2 (2026-11-28): grace and late policies (window, free graces, every X = 1 absent, reset each window / every N days / never), policy absent days dated on the last arrival and linked to it, coverage (everyone, departments, designations, employees, Except) with most specific winning, exemptions, versions with effective dates, Recalculate from date; Policies tab; Policy Absent in Absent report, Monthly summary and printed report; migration `20261128180000_attendance_policies`; 32 e2e checks
- [x] Change (2026-12-01): Attendance Report PDF. Filters From, To, Department, Employee (plus Search and Status); lists return at most 2,000 day records and 2,000 policy absences and say when they were cut off (warning on screen and in the PDF); A4 portrait PDF built in the browser (jsPDF + jspdf-autotable, `frontend/src/lib/attendance-pdf.ts`): letterhead (company name, address, phone, email), title block, one section per employee sorted by name with oldest-first rows and policy absences merged by date, totals line, Overall Summary, "Page X of Y"; Print opens it in a new tab with the print dialog (downloads if the popup is blocked), Download PDF saves `attendance-report-YYYY-MM-DD.pdf`

## Module 6: Leave Management (2026-11-28)
- [x] Leave types (Casual, Sick, Annual, Compensatory, Maternity, Unpaid seeded; add/edit, half day, paid/unpaid, needs document) and policy days per service year by employee category, with carry forward up to a limit; migration `20261128190000_leave`
- [x] Balances per service year from each employee's hiring anniversary (entitled, carried, used, waiting, left); no stored balances
- [x] Leave request and Leave on behalf (HR/Admin/Manager/Supervisor); weekly off days and holidays not counted; half days; overlap check; balance check
- [x] Compensatory leave only for a holiday duty day or a day with 4+ hours overtime, claimed once; maternity at most 112 calendar days and 2 years of service
- [x] Approval workflow per department (reporting superior or a named person, in order); no steps = HR/Admin; HR/Admin can decide at any step; reject needs a reason
- [x] Withdraw a pending request; cancelling approved leave needs a reason and goes through the same approval; HR/Admin/Manager can cancel directly; history of every action; audit log
- [x] Approved leave marks attendance days On leave
- [x] Screens: My Leave, Approvals, All/Team Requests, Leave Policy, Leave Workflows
- [x] e2e checks (68)
- [ ] Leave document upload (waits for file storage, shared with photo/logo upload)
- [ ] Probation/trial end alerts (with Notifications, 3.12)

## Module 7: Duty Roster + Roster Approvals (2026-11-28)
- [x] `RosterEntry` (one row per employee per day: a shift or a day off; Pending / Removal pending keep the duty they would replace); migration `20261128200000_roster`
- [x] Rules: today and later take effect at once; past dates need a reason; HR/Admin past changes apply at once; Manager/Supervisor past changes wait for HR/Admin; clearing a past duty is Removal pending; Manager/Supervisor see and edit their own department only; audit log
- [x] Attendance follows the roster: a rostered shift is a working day (even on the shift's weekly off), a rostered day off is a weekly off; pending changes count only once approved
- [x] Duty Roster screen: week/month grid, staged edits with Save/Discard, Random Roster, Assign Multiple (rotate shifts month to month), random day off per employee, stat cards, Today's Coverage, sticky Shift Summary, legend, attendance dots, leave and holidays
- [x] Roster Approvals screen (HR/Admin): new duty / change / clear, who asked and why, approve or reject one or many; decisions act on the exact row and repeat approvals are harmless
- [x] My Calendar for employees (own roster, month calendar)
- [x] e2e checks (42)
- [ ] Employee notifications on duty changes (with Notifications, 3.12)

## Module 8: Dashboard (2026-11-30)
- [x] Backend `/dashboard/overview` (HR/Admin/Director hospital-wide, Manager/Supervisor own department), `/dashboard/analytics` (HR/Admin/Director), `/dashboard/me` (everyone); all limited by the same employee scope as the rest of the system
- [x] HR/Admin dashboard: quick actions, today tiles, devices online, late and on leave today, 7-day trend, today's split, departments today, pending approvals, devices, recent activity, workforce insights, latest punches
- [x] Director dashboard (read-only): coverage by shift, trends, departments, late/absence by department, leave used by department and type, employee growth, headcount by designation, devices, waiting decisions
- [x] Manager/Supervisor dashboard: team today (absent and late first), pending approvals, my next 7 days, late and on leave, team trend, team leave coming up, team punches, my leave balance
- [x] Employee dashboard: my day, month tiles, next 7 days, leave balance, recent requests, upcoming holidays
- [x] Change password kept on every dashboard (folded)
- [x] e2e checks (21)
- [ ] Overtime requests (no overtime request flow yet)

## Change request: dashboard spacing (2026-11-30)
- [x] Wider content area (up to 1600px) with tighter page padding in the portal shell
- [x] Line and column charts redraw at their real width instead of stretching

## Change request: automatic employee logins (owner request, 2026-11-30)
- [x] Adding an employee creates the login at once: username and first password are both the Employee ID (stored hashed), role from the form (default Employee)
- [x] `mustChangePassword` set; backend guard blocks every other route until the password is changed; flag cleared after a successful change
- [x] New password cannot be the Employee ID (backend and change-password screen)
- [x] Shared `initialLogin()` helper for any future bulk import; no backfill needed (every employee profile already requires a login)
- [x] Reset password still gives a random temporary password

## Change request: Users & Roles (owner request, 2026-11-30)
**Backend**
- [x] `/users` (HR/Admin): list with role and search, create HR/Admin accounts (new, or link an existing employee), edit name/email/role/active, reset password; all audited (`USER_CREATED`, `USER_UPDATED`, `PASSWORD_RESET`)
- [x] Rules: only Admin creates or changes Admin accounts; no self role change or self deactivation; last active Admin kept; Employee ID roles need an employee profile; employee profiles are deactivated through Resign
- [x] New and reset accounts must change the temporary password at first sign-in

**Frontend**
- [x] Users & Roles screen (HR/Admin menu): list, filters, Add user, Edit, Reset password, temporary password shown once
- [x] Add user with Director/Manager/Supervisor/Employee opens Add employee with that role selected
- [x] Employee form leaves HR/Admin access of a linked employee unchanged
- [x] No username field: Add user asks only Role, Full name and Email (HR/Admin sign in with the email; other roles go to Add employee, where the Employee ID is the sign-in name)
- [x] Fix (2026-12-06): emails trimmed and lower-cased on save and at Administrator Login; warning for common domain typos (gmali.com, hotmial.com, ...) before saving
- [x] Fix (2026-12-06): an HR/Admin account can never lose its email (checked in the backend); an Employee ID login's email can be cleared; Edit with no changes says nothing was saved

## Change request: device users can sign in (owner report, 2026-11-30)
- [x] Import from Device: people on the terminal without an HRM employee become employees with a login (Employee ID = device user ID, first password = Employee ID, forced change); earlier punches linked; nothing written to the device; audited (`EMPLOYEES_IMPORTED`)
- [x] Employee login ignores leading zeros (18 finds 018)
- [x] Devices → Employees tab shows how many device users are not in HRM, with an Import button

## Change request: Roles & Permissions (owner request, 2026-12-02)
- [x] `RolePermission` table (migration `20261202090000_role_permissions`) stores only changes from the built-in defaults; defaults equal the access each role had before
- [x] 29 permissions across Dashboard, Employees, Users & Roles, Organization, Shifts, Holidays, Devices, Attendance, Leave and Duty Roster (`backend/src/common/permissions.ts`)
- [x] Every protected route uses `@Permission(...)`, checked by a global guard; roster editing and direct leave cancel follow the same permissions
- [x] Administrators always hold every permission; "Change role permissions" is Administrator-only (no lock-out)
- [x] `GET /permissions/me`, `GET/PUT /permissions`, `POST /permissions/reset`; changes audited (`PERMISSIONS_CHANGED`, `PERMISSIONS_RESET`)
- [x] Roles & Permissions screen (Admin): checkbox matrix per role, save, reset to defaults, marks changes from default
- [x] Menu and buttons follow the permissions (a role given a screen gets it in its menu)
- [x] Data scope unchanged: department limits, Supervisor never sees a Manager, Employees only themselves

## Change request: Administrator access (owner request, 2026-12-06)
- [x] `npm run admin:access -- <email> "Full Name"` creates the first Administrator, or gives an existing Administrator a new temporary password (must be changed at first sign-in); refuses non-Administrator accounts; audited
- [x] Demo users off on the live server (`npm run demo:remove`, see Module 0); the real Administrator signs in with their own email

## Bug fixes: roles, scoping and approvals (2026-12-06)
- [x] Only an Administrator can edit, reset the password of, resign or reinstate an Administrator's employee profile; HR gets 403 (backend) and the buttons are hidden
- [x] Employee edit, resign, reinstate and reset password follow the actor's data scope (department; a Supervisor never a Manager), not only the employee list
- [x] Nobody changes their own role, resets their own password (use Change password) or resigns themselves; HR/Admin roles are changed only on Users & Roles; the last active Administrator cannot be resigned
- [x] Attendance corrections: a role given `attendance.approve` decides only inside its own scope and never on its own request; a correction is claimed before it is applied, so a double click or two approvers cannot apply it twice (put back to pending if applying fails)
- [x] Leave: the overlap check looks at every overlapping request, so a third half day on a day that already has a morning and an afternoon half is refused; a Manager cancels their own approved leave through Request cancel like everyone else
- [x] Employee page: Edit, Reset password and Resign/Reinstate each follow their own permission (`employees.edit`, `employees.resetPassword`, `employees.resign`)

## Module 9: Reports & Activity Log (2026-12-14, owner report "Reports not active")
- [x] Reports menu item was "Soon" because the screen did not exist; it now opens `/reports` for HR, Administrator and Director (permission `reports.view`, can be given to Manager/Supervisor on Roles & Permissions, who then only see their own department)
- [x] Backend `GET /reports/attendance` (per-employee totals for up to 366 days: present, late, absent, policy absent, on leave, holiday, weekly off, missing punch, worked, late minutes, overtime; grand totals), `GET /reports/leave` (requests that overlap the period, filters type/status, totals per leave type), `GET /reports/employees` (staff list without salary or private fields, headcount per department, joined/left in a period); all use the same employee scope as the rest of the system; at most 5,000 rows with a cut-off warning
- [x] Reports screen: three tabs, filters (dates, department, search, leave type/status, employee status), summary tiles, Export CSV (Excel-friendly UTF-8) and Print (letterhead, A4, menus hidden)
- [x] Audit Log screen `/audit` (permission `audit.view`, Administrator by default): filters by date (hospital time zone), action and search; 50 per page; details expand; Export CSV of the whole filtered log (up to 10,000 entries) and Print; backend `GET /audit`, `GET /audit/actions`
- [x] No database change (no migration)
- [x] e2e checks (25), `npm run test:reports`

## Bug fixes: approvals, dates and exports (2026-12-16, owner request "fix the bugs")
- [x] Leave: approve, reject, withdraw, request cancel and cancel claim the request before changing it, so a double click or two approvers at once cannot approve the same tier twice (which skipped the next tier) or decide twice; the second click gets "Someone else changed this request a moment ago"
- [x] Roster Approvals: a role given `roster.approve` other than HR/Admin sees and decides only requests inside its own scope (department; a Supervisor never a Manager) and never its own; the queue count follows the same rule; each decision only applies if the row is unchanged since it was read, so an approve and a reject at once never both apply
- [x] Dates in every filter and form must be exactly YYYY-MM-DD (`IsYmd` in `backend/src/common/ymd.ts`); "2026-12" or "20261201" used to pass and broke date maths
- [x] Employee Report: "Left in period" counted 0 while the list showed active staff (the default); the headcount now always counts active and resigned staff and the Status filter narrows only the list
- [x] CSV exports (Reports, Audit Log): text starting with = + - @ is written with a leading apostrophe so Excel never runs it as a formula; the download link is no longer revoked before the browser starts it; Audit Log export shows an error instead of failing silently and cannot be started twice
- [x] e2e checks added (leave 69, roster 45, reports 27); all suites pass on a throwaway database

## Later modules (build order, tasks TBD until each starts)
- [x] 1. Org Structure (Departments, Designations, Shifts), 2026-11-28
- [x] 2. Employees, 2026-11-28
- [x] 3. Devices (built early on owner request, 2026-11-28; see below)
- [x] 4. Government Holidays, 2026-11-28
- [x] 5. Attendance, 2026-11-28
- [x] 6. Leave Management, 2026-11-28
- [x] 7. Duty Roster + approval workflow, 2026-11-28
- [x] 8. Dashboard, 2026-11-30
- [x] 9. Reports & Activity Log, 2026-12-14
- [ ] 10. Search, Director oversight, polish
- [ ] 11. Testing and final README review

## Future work (not in current build)
- [ ] PDF/spreadsheet file export (Attendance Report PDF done 2026-12-01; other screens still CSV or print)
- [ ] Real-time push synchronization from device
