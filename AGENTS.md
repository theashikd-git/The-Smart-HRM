# AGENTS.md  Smart HRM

Guidance for AI agents and contributors working in this repository.

## Project
Smart HRM: hospital HR system (employees, shifts, duty roster, biometric attendance, leave). Source of truth for requirements: the Smart HRM Project Proposal (see `plan.md`). Use only facts from it; mark anything unknown as TBD.

## Stack
Next.js 14 + TypeScript + Tailwind + React Query + Zustand + Recharts (frontend); NestJS + Prisma + class-validator + JWT (backend); PostgreSQL; ZKTeco via our own TCP protocol driver (`backend/src/devices/zkteco/zk-protocol.ts`) behind a `ZktecoClient` interface.

## Rules
- **No Docker.** Do not add docker-compose.yml, Dockerfiles or .dockerignore files, and do not mention Docker in code or docs. The project runs with only Node.js and PostgreSQL installed locally.
- Enforce role-based access in the backend, never only in the UI. Protect routes with `@Permission('module.action')` (catalog and defaults in `backend/src/common/permissions.ts`); new protected actions need a catalog entry. Administrators always hold every permission.
- Roles: Employee, Supervisor, Manager, HR/Admin, Director (read-only, hospital-wide).
- Logins: HR/Admin sign in with email, everyone else with Employee ID. A new employee's first password is their Employee ID; every new or reset account must change its password at first sign-in (backend guard). Only an Administrator creates or changes Administrator accounts (Users & Roles).
- A Supervisor must not view or act on a Manager's data. Leave on behalf only within the actor's own department.
- All device calls go through `ZktecoClient`; the real ZKTeco TCP driver is the default (`DEVICE_MODE=real`); the mock driver is an explicit opt-in (`DEVICE_MODE=mock`) for demos and tests. Queue device commands.
- Device or sync failure must never break the rest of the system.
- Log security-relevant and data-changing actions to the audit log.
- Build one module at a time in the order in `task.md`; within a module: Database → Backend → Frontend → Roles.
- Out of scope: payroll, native mobile app, multi-vendor devices, multi-hospital.

## Git
- Author name: `X-Pie`. Never use another author name.
- One small commit per step, format `feat(module): message`.
- Never backdate commits or rewrite history.

## Housekeeping
After each module: tick tasks in `task.md`, add a line to `tracker.md` (date, module, what was done, who), then report in two lines (what was built, how to test) and wait for "next".
