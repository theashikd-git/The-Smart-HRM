# Smart HRM — Tasks

Per module, tasks are grouped Database → Backend → Frontend → Roles. Tasks are added here when the module's build starts. Tick `[x]` when done.

## Module 0 — Foundation
**Database**
- [x] PostgreSQL setup via local install (`.env` + Prisma migrations), no Docker
- [x] Prisma schema: `User` (role enum, employee ID, email, password hash), `AuditLog`
- [x] Initial migration and demo-user seed (6 users)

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
- [ ] Per-role module screens (added by later modules)

## Change request — Remove Docker (owner request, 2026-11-18)
- [x] Delete docker-compose.yml, backend/frontend Dockerfiles and .dockerignore files
- [x] Replace root `.env.example` with `backend/.env.example` and `frontend/.env.local.example`
- [x] Remove Docker from plan.md, task.md, tracker.md wording and AGENTS.md (rule: no Docker)
- [x] Write README: create database, set up .env, run backend, run frontend, seed demo users

## Module 3 — Devices (owner request, 2026-11-28, built before Org Structure/Employees)
**Database**
- [x] `Device`, `DevicePunch` (no duplicate punches), `DeviceLog` (sync history / activity); migration `20261128120000_devices`

**Backend**
- [x] `ZktecoClient` interface; mock driver (default) and node-zklib real driver; `DEVICE_MODE=mock|real`
- [x] Per-device command queue; device failures return `success: false` and never break the API
- [x] Add / edit / remove device, status, test connection + device info, sync time, restart
- [x] Sync from Device (pull punches, linked to employees by Employee ID); automatic pull timer and heartbeat
- [x] Push one employee, bulk sync all, delete from device, clear fingerprint templates
- [x] Sync history, recent punches, audit log entries (`DEVICE_*`)
- [x] e2e device checks (32) in mock mode
- [ ] Verify the real driver on a physical uFace 800 Plus

**Frontend**
- [x] Portal layout fixed: sidebar + top bar aligned, mobile menu
- [x] Devices screen: list with status, add/edit form, actions, employees on device, punches, sync history

**Roles**
- [x] HR/Admin manage devices; removal Admin only; Director read-only; others no access (enforced in backend)

## Later modules (build order, tasks TBD until each starts)
- [ ] 1. Org Structure (Departments, Designations, Shifts)
- [ ] 2. Employees
- [x] 3. Devices (built early on owner request, 2026-11-28; see below)
- [ ] 4. Government Holidays
- [ ] 5. Attendance
- [ ] 6. Leave Management
- [ ] 7. Duty Roster + approval workflow
- [ ] 8. Dashboard
- [ ] 9. Reports & Activity Log
- [ ] 10. Search, Director oversight, polish
- [ ] 11. Testing and final README review

## Future work (not in current build)
- [ ] PDF/spreadsheet file export
- [ ] Real-time push synchronization from device
