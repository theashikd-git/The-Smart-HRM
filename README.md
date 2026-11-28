# Smart HRM

A hospital Human Resource Management System: employees, shifts, duty rosters, biometric attendance and leave management in one role-based web app. Built from the Smart HRM project proposal (Team Xpie). Build progress: see `task.md` and `tracker.md`.

**Stack:** Next.js 14 (frontend), NestJS + Prisma (backend), PostgreSQL. Runs with only Node.js and PostgreSQL installed. No Docker.

## Requirements
- Node.js 20 or newer (includes npm)
- PostgreSQL 14 or newer, running locally

## 1. Create the database
Open a terminal and connect as the PostgreSQL admin user (the `psql` command is installed with PostgreSQL):

```
psql -U postgres
```

Then run:

```sql
CREATE USER hrm WITH PASSWORD 'hrm_password' CREATEDB;
CREATE DATABASE hrm OWNER hrm;
\q
```

(`CREATEDB` lets Prisma create its temporary shadow database during development migrations. Use a different password if you like and put the same one in `.env`.)

## 2. Set up the `.env` files
From the project folder:

```
cd backend
copy .env.example .env        # Windows (cmd).  On macOS/Linux: cp .env.example .env
```

Open `backend/.env` and check `DATABASE_URL` matches your database, and set `JWT_SECRET` to a long random string.

The frontend needs no setup when the API runs on port 4000. Otherwise copy `frontend/.env.local.example` to `frontend/.env.local` and edit it.

## 3. Install, migrate and seed the demo users
Still inside `backend`:

```
npm install
npx prisma migrate deploy
npm run db:seed
```

`migrate deploy` creates the tables. `db:seed` adds the demo users (safe to run again; it never overwrites existing users).

## 4. Run the backend
```
npm run start:dev
```
The API runs at http://localhost:4000/api (health check: http://localhost:4000/api/health).

## 5. Run the frontend
In a second terminal:

```
cd frontend
npm install
npm run dev
```
Open http://localhost:3000.

## Demo users
All demo accounts use the password `Password@123`. Change or remove them before real use.

| Login tab | Sign in with | Role |
|---|---|---|
| Administrator Login | `admin@hrm.local` | Admin |
| Administrator Login | `hr@hrm.local` | HR |
| Employee Login | `001` | Director |
| Employee Login | `002` | Manager |
| Employee Login | `003` | Supervisor |
| Employee Login | `004` | Employee |

HR and Admin log in with email and password. Everyone else logs in with Employee ID and password.

## Employees, Organization and Shifts
Sign in as HR or Admin. Set up in this order:
1. **Organization**: add designations (e.g. Staff Nurse), then departments, and tick the designations each department uses. Only an Administrator can edit the Company tab.
2. **Shifts**: add fixed shifts (start and end time, overnight is fine) or flexible shifts (hours per day), with grace minutes and weekly off days.
3. **Employees**: Add employee. The Employee ID is filled with the next free number (005, 006, ...). The form has four tabs: Private Information, Device Access Settings, Attendance Settings and Payroll Settings. After saving you get a **temporary password** once; the employee signs in on the Employee Login tab and must set their own password first. New employees are sent to every active device automatically. Resign turns their login off and removes them from the devices; Reinstate brings them back.

Managers and Supervisors see their own department under **My Team** (a Supervisor never sees a Manager). The Director sees everyone, read-only. Every Employee ID login has **My Profile**.

## Biometric device (fingerprint)
Sign in as HR or Admin and open **Devices** in the menu. Add a device with its IP address and port (ZKTeco default 4370), then use **Test connection**, **Send all employees** and **Sync from device**. Director can view devices read-only; only Admin can remove a device.

The backend runs in **mock mode** by default, so everything works without hardware. In mock mode any IP starting with `192.0.2.` acts as an offline device, so you can see how errors look.

To use the real uFace 800 Plus: connect it to the same network as the server, give it a fixed IP, then in `backend/.env` set `DEVICE_MODE=real` and restart the backend. The real driver is written but not yet tested on a physical device.

## After pulling new code
From `backend`: stop `npm run start:dev`, then run `npm install`, `npx prisma migrate deploy` and `npm run start:dev`. Use `migrate deploy`, not `migrate dev`: it never resets the database and does not need the CREATEDB permission. If a command ever offers to reset the database, answer **no**.

From `frontend`: stop `npm run dev`, run `npm install`, then `npm run dev`. If the screen looks stale, delete the `frontend/.next` folder once and start again.

## Tests
With the database seeded, from `backend`: `npm run test:e2e`. It runs the login checks (every role, wrong passwords, role separation, change password, audit log) and the device checks (add/edit/remove, roles, test connection, push employees, sync punches without duplicates, offline device, audit log), plus organization, shift and employee checks (roles, temporary password, resign). Devices run in mock mode. It restores the demo password and removes its own test data afterwards.

## Project documents
`plan.md` (scope and plan), `task.md` (tasks per module), `tracker.md` (progress log), `AGENTS.md` (rules for contributors and AI agents), `AI_WORKFLOW.md`.
