# Smart HRM — Task List

Source: Smart HRM Project Proposal (Team Xpie, Project 300, submitted 2026-11-18) and plan.md (updated 2026-11-30).
Anything the proposal does not state is marked TBD.

## 1. Summary
Smart HRM is a web-based Human Resource Management System for a hospital. It brings employee profiles, shifts, duty rosters, biometric attendance and leave data into one role-based system. It replaces separate biometric terminals, spreadsheets and paper records that fall out of sync.

## 2. Scope

### Included
- Employee, department, designation and shift management (the employee record drives leave entitlement, shift assignment and device enrollment).
- ZKTeco biometric terminal integration: send employees to the device, pull punches. A mock device with the same interface is used until hardware is available.
- Attendance processing: punch intake, manual correction, automatic late / overtime / early-out / absence calculation against the employee's shift.
- Leave policy with seven types (Permanent, Provision, Contractual, Trial, Compensatory, Maternity, Unpaid): balances, carry-forward, multi-tier department-aware approval, leave on behalf of another employee, cancellation by HR/Admin/Manager.
- Government holiday calendar that overrides attendance on holidays.
- Role portals: Employee, Supervisor, Manager, HR/Admin, plus Director oversight.
- Duty roster scheduling (manual, assign-multiple, automatic, random) with approval workflow for past-date changes.
- Dashboards, reports with CSV export and print, system-wide audit log.
- Self-service change password in every portal.

### Not included
- Payroll calculation and salary disbursement.
- Native mobile app (web works in a mobile browser).
- More than one biometric vendor, or more than one hospital/company per deployment.

### Future work (after the 12-week plan)
- PDF/spreadsheet file export (the Attendance Report PDF was brought forward on 2026-12-01).
- Real-time push sync from the device.

## 3. Roles
| Role | Access |
|---|---|
| Employee | Own dashboard, attendance, leave balance; submits leave requests |
| Supervisor | Approves leave and views attendance for own department team; one tier below Manager; cannot see or act on a Manager's information |
| Manager | Approves leave, views team attendance/leave, plans duty roster, files leave on behalf (own department only); has visibility into Supervisors |
| HR / Admin | Manages employees, departments, devices, leave policy, roster approvals; full system access |
| Director | Read-only, hospital-wide attendance and leave monitoring, independent of department headship |

## 4. Tech Stack
- Frontend: Next.js 14 (App Router), TypeScript, Tailwind CSS, TanStack React Query, Zustand, Recharts
- Backend: NestJS, Prisma ORM, class-validator, JWT
- Database: PostgreSQL
- Device: ZKTeco terminal (e.g. uFace 800 Plus) over TCP via node-zklib; single `ZktecoClient` interface, mock + real implementations, switched by one environment variable
- Infra: runs directly with Node.js and PostgreSQL installed on the machine; on-premise, no external cloud dependency. **No Docker** (owner decision, 2026-11-18; the proposal mentions Docker Compose, this overrides it).
- Tools: Git/GitHub, Postman, Figma

## 5. Architecture
Three tiers: Next.js frontend → NestJS API (owns all business logic, validation, access control) → PostgreSQL via Prisma. The device sits behind the `ZktecoClient` interface in the backend. Device commands are queued because terminals typically allow one session at a time, and connection drops trigger automatic reconnect.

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

## 7. Non-Functional Requirements
- Security: RBAC enforced on the backend; JWT; self-service password change.
- Reliability: device reconnect; queued device commands; a device/sync failure must not stop the rest of the system.
- Usability: purpose-built view per role.
- Maintainability: device driver isolated behind one interface.
- Deployability: on-premise, plain Node.js + PostgreSQL (no Docker).
- Performance: dashboards and attendance lists load in about 3 s for a hospital-sized dataset (lazy-loaded screens, light list queries, batched dashboard queries, DB indexes, compression).
- Availability: during hospital working hours.

## 8. Build Order and Tasks
Order: Foundation → Org Structure → Employees → Devices → Holidays → Attendance → Leave → Duty Roster → Dashboard → Reports & Activity Log → Search & Director polish. Roles are handled inside each module.

### 8.0 Foundation
- [ ] Repo setup on GitHub; branch strategy for the two-person team
- [ ] NestJS backend scaffold (Prisma, class-validator, JWT)
- [ ] Next.js 14 frontend scaffold (App Router, TypeScript, Tailwind, React Query, Zustand, Recharts)
- [ ] PostgreSQL set up locally, no Docker; Prisma migrations working
- [ ] Auth: login, JWT, RBAC guards for Employee / Supervisor / Manager / HR-Admin / Director
- [ ] Self-service change password (shared component for every portal)
- [ ] Force password change at first sign-in
- [ ] Audit log plumbing (so every later module writes to it)
- [ ] Postman collection started

### 8.1 Org Structure
- [ ] Departments CRUD
- [ ] Designations CRUD
- [ ] Shifts CRUD (shift definitions, grace period: TBD)

### 8.2 Employees
- [ ] Employee CRUD (profile drives leave entitlement, shift assignment, device enrollment)
- [ ] Auto-create user account: username and first password = Employee ID
- [ ] HR/Admin accounts created on the Users & Roles screen with a temporary password
- [ ] Role assignment and department-aware hierarchy (Supervisor below Manager; Supervisors cannot see Manager data)

### 8.3 Devices
- [ ] `ZktecoClient` interface
- [ ] Mock implementation
- [ ] Real implementation via node-zklib (verify on hardware later)
- [ ] Env variable to switch mock/real
- [ ] Command queue (one session at a time) and automatic reconnect
- [ ] Send employees to device; pull punches
- [ ] Failure isolation: device errors must not break the rest of the system

### 8.4 Government Holidays
- [ ] Holiday calendar CRUD
- [ ] Holiday override applied to attendance

### 8.5 Attendance
- [ ] Punch intake from device
- [ ] Manual correction with audit trail
- [ ] Calculation against shift: late, overtime, early-out, absence (rules: TBD)
- [ ] Attendance lists per role, target about 3 s load (indexes, light queries)

### 8.6 Leave Management
- [ ] Seven leave types: Permanent, Provision, Contractual, Trial, Compensatory, Maternity, Unpaid
- [ ] Balances and carry-forward (numbers and rules: TBD)
- [ ] Multi-tier, department-aware approval (chain details: TBD)
- [ ] Leave on behalf of another employee (Manager: own department only)
- [ ] Cancellation by HR/Admin/Manager
- [ ] Employee notification (channel: TBD)

### 8.7 Duty Roster
- [ ] Manual scheduling
- [ ] Assign-multiple
- [ ] Automatic generation
- [ ] Random generation
- [ ] Fairness check using previous 60 days, with tests
- [ ] Approval workflow for past-date changes (HR/Admin approves)

### 8.8 Dashboard
- [ ] Per-role dashboards (Employee, Supervisor, Manager, HR/Admin, Director)
- [ ] Batched dashboard queries; lazy-loaded screens
- [ ] Team On Leave look-ahead

### 8.9 Reports & Activity Log
- [ ] Reports with CSV export and print
- [ ] System-wide activity/audit log viewer

### 8.10 Search & Director Polish
- [ ] Cross-module search
- [ ] Director read-only hospital-wide oversight
- [ ] Compression and final performance pass

### Cross-cutting
- [ ] Test strategy and coverage targets (TBD)
- [ ] Deployment target and hardware details (TBD)
- [ ] UI design (Figma file not provided; TBD)

### Future work
- [ ] PDF/spreadsheet export (Attendance Report PDF done 2026-12-01)
- [ ] Real-time push sync from the device

## 9. Risks
| Risk | Mitigation |
|---|---|
| Hardware access | Mock device first; verify on the real device later |
| Device session limits | Command queue |
| Role hierarchy leaks | Enforced in the backend, not the UI |
| Data consistency across employee / device / attendance / leave / roster | Employee record as the single source; shared services |
| Roster fairness | Tested generator using the previous 60 days |
| Scope creep | Hold to the Included / Not included lists above |
| Two-person team coordination | Git branches |

## 10. Decisions and TBD

### Decided
- No Docker; plain Node.js + PostgreSQL (2026-11-18, overrides the proposal's Docker Compose).
- A new employee's username and first password are the Employee ID, changed at first sign-in. HR/Admin accounts are created on the Users & Roles screen with a temporary password (2026-11-30).

### TBD
- Database schema details, API route names, UI design (Figma file not provided)
- Shift definitions, grace period, overtime rules, working-day policy
- Leave entitlement numbers and carry-forward rules per type
- Approval chain details per department
- Notification channel for "employee is notified" (in-app / email / other)
- Hosting, hardware, and deployment target specifics
- Test strategy and coverage targets
