# Smart HRM — Plan

Source: Smart HRM Project Proposal (Team Xpie, Project 300, submitted 2026-11-18). Anything the proposal does not state is marked TBD.

## 1. Summary
Smart HRM is a web-based Human Resource Management System for a hospital. It brings employee profiles, shifts, duty rosters, biometric attendance and leave data into one role-based system. It replaces separate biometric terminals, spreadsheets and paper records that fall out of sync.

## 2. Scope
**Included**
- Employee, department, designation and shift management (employee record drives leave entitlement, shift assignment and device enrollment).
- ZKTeco biometric terminal integration: send employees to the device, pull punches. A mock device with the same interface is used until hardware is available.
- Attendance processing: punch intake, manual correction, automatic late / overtime / early-out / absence calculation against the employee's shift.
- Leave policy with seven types (Permanent, Provision, Contractual, Trial, Compensatory, Maternity, Unpaid): balances, carry-forward, multi-tier department-aware approval, leave on behalf of another employee, cancellation by HR/Admin/Manager.
- Government holiday calendar that overrides attendance on holidays.
- Role portals: Employee, Supervisor, Manager, HR/Admin, plus Director oversight.
- Duty roster scheduling (manual, assign-multiple, automatic, random) with approval workflow for past-date changes.
- Dashboards, reports with CSV export and print, system-wide audit log.
- Self-service change password in every portal.

**Not included**
- Payroll calculation and salary disbursement.
- Native mobile app (web works in a mobile browser).
- More than one biometric vendor, or more than one hospital/company per deployment.

**Future work (after the 12-week plan):** PDF/spreadsheet file export; real-time push sync from the device.

## 3. Roles
| Role | Access |
|---|---|
| Employee | Own dashboard, attendance, leave balance; submits leave requests |
| Supervisor | Approves leave and views attendance for own department team; one tier below Manager; cannot see or act on a Manager's information |
| Manager | Approves leave, views team attendance/leave, plans duty roster, files leave on behalf (own department only); has visibility into Supervisors |
| HR / Admin | Manages employees, departments, devices, leave policy, roster approvals; full system access |
| Director | Read-only, hospital-wide attendance and leave monitoring, independent of department headship |

## 4. Tech stack (from proposal)
- Frontend: Next.js 14 (App Router), TypeScript, Tailwind CSS, TanStack React Query, Zustand, Recharts
- Backend: NestJS, Prisma ORM, class-validator, JWT
- Database: PostgreSQL
- Device: ZKTeco terminal (e.g. uFace 800 Plus) over TCP via node-zklib; single `ZktecoClient` interface, mock + real implementations, switched by one environment variable
- Infra: runs directly with Node.js and PostgreSQL installed on the machine; on-premise, no external cloud dependency. **No Docker** (owner decision, 2026-11-18; the proposal mentions Docker Compose, this overrides it).
- Tools: Git/GitHub, Postman, Figma

## 5. Architecture
Three tiers: Next.js frontend → NestJS API (owns all business logic, validation, access control) → PostgreSQL via Prisma. The device sits behind the `ZktecoClient` interface in the backend; device commands are queued because terminals typically allow one session at a time; connection drops trigger automatic reconnect.

## 6. Modules
1. Employees
2. Departments, Designations, Shifts
3. Devices
4. Attendance
5. Leave Management
6. Government Holidays
7. Duty Roster (+ approval workflow)
8. Dashboard
9. Reports & Activity Log
10. User Accounts & Security
Advanced: cross-module search, Director oversight, Team On Leave look-ahead.

## 7. Non-functional requirements
- Security: RBAC enforced on the backend; JWT; self-service password change.
- Reliability: device reconnect; queued device commands; a device/sync failure must not stop the rest of the system.
- Usability: purpose-built view per role.
- Maintainability: device driver isolated behind one interface.
- Deployability: on-premise, plain Node.js + PostgreSQL (no Docker).
- Performance: dashboards and attendance lists load in about 3 s for a hospital-sized dataset (lazy-loaded screens, light list queries, batched dashboard queries, DB indexes, compression).
- Availability: during hospital working hours.

## 8. Module build order (proposed)
See `task.md`. Order: Foundation → Org Structure → Employees → Devices → Holidays → Attendance → Leave → Duty Roster → Dashboard → Reports & Activity Log → Search & Director polish. Roles are handled inside each module.

## 9. Risks (from proposal)
Hardware access (mock first, verify on real device later); device session limits (queue); role hierarchy enforced in backend; data consistency across employee/device/attendance/leave/roster; roster fairness (tested generator using previous 60 days); scope; two-person team coordination via Git branches.

## 10. TBD
- Database schema details, API route names, UI design (Figma file not provided)
- Shift definitions, grace period, overtime rules, working-day policy
- Leave entitlement numbers and carry-forward rules per type
- Approval chain details per department
- Notification channel for "employee is notified" (in-app / email / other)
- Default login credentials / seed data (decided 2026-11-30: a new employee's username and first password are the Employee ID, changed at first sign-in; HR/Admin accounts are created on the Users & Roles screen with a temporary password)
- Hosting, hardware, and deployment target specifics
- Test strategy and coverage targets
