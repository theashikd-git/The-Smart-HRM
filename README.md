# Smart HRM

A hospital Human Resource Management System: employees, shifts, duty rosters, biometric attendance and leave management in one role-based web app. Built from the Smart HRM project proposal (Team Xpie). Build progress: see `task.md` and `tracker.md`. How logins and roles are created: see `USER_CREATION.md`.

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

## 3. Install and migrate
Still inside `backend`:

```
npm install
npx prisma migrate deploy
npm run db:seed
```

`migrate deploy` creates the tables. `db:seed` adds demo users only when `SEED_DEMO=1` is set (see Demo users below); it never overwrites existing users. For real use, create the first Administrator with `npm run admin:access`.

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
Demo users are for development and the e2e tests only. They are created only when asked for: from `backend` run `SEED_DEMO=1 npm run db:seed` (PowerShell: `$env:SEED_DEMO='1'; npm run db:seed`). They all use the password `Password@123`. A plain `npm run db:seed` creates none.

| Login tab | Sign in with | Role |
|---|---|---|
| Administrator Login | `admin@hrm.local` | Admin |
| Administrator Login | `hr@hrm.local` | HR |
| Employee Login | `001` | Director |
| Employee Login | `002` | Manager |
| Employee Login | `003` | Supervisor |
| Employee Login | `004` | Employee |

**Remove them before real use:** from `backend` run `npm run demo:remove`. It turns the six accounts off (login disabled, the four demo employees marked resigned) instead of deleting them, so their history stays. It leaves the devices alone and refuses to run unless another active Administrator exists. On this server they were turned off on 2026-12-06.

**First Administrator / locked out?** From `backend` run `npm run admin:access -- you@example.com "Full Name"`. It creates the Administrator (or gives an existing one a new password) and prints a temporary password that must be changed at first sign-in, and writes the action to the audit log.

HR and Admin log in with email and password. Everyone else logs in with Employee ID and password. Each portal opens on its own **Dashboard** (HR/Admin, Director, Manager/Supervisor, Employee).

## Employees, Organization and Shifts
Sign in as HR or Admin. Set up in this order:
1. **Organization**: add designations (e.g. Staff Nurse), then departments, and tick the designations each department uses. Only an Administrator can edit the Company tab.
2. **Shifts**: add fixed shifts (start and end time, overnight is fine) or flexible shifts (hours per day), with grace minutes and weekly off days.
3. **Employees**: Add employee. The Employee ID is filled with the next free number (005, 006, ...). The form has four tabs: Private Information, Device Access Settings, Attendance Settings and Payroll Settings. Saving creates the login automatically: the **username and first password are both the Employee ID** (e.g. 005 / 005). The employee signs in on the Employee Login tab and must set their own password before anything else opens (the new password cannot be the Employee ID). **Reset password** gives a random temporary password, also changed at the next sign-in. New employees are sent to every active device automatically. Resign turns their login off and removes them from the devices; Reinstate brings them back.

4. **Roles & Permissions** (Administrator): a checkbox grid of what each role may view and do in every module (for example view employees, edit employees, manage devices, approve corrections). The server enforces it on every request and the menus and buttons follow it. **Reset to defaults** restores the standard access. Administrators always keep every permission; department limits still apply.

5. **Users & Roles** (HR and Admin): every login account in one list, with role, sign-in name, employee profile and status. **Add user** creates HR or Administrator accounts (email sign-in), either as a new account or by giving an existing employee that access (they keep their employee profile and sign in with the email from then on). Choosing Director, Manager, Supervisor or Employee opens Add employee with that role already selected, because those roles sign in with an Employee ID and need an employee profile. Every new or reset account gets a temporary password and must change it at first sign-in. Only an Administrator can create or change Administrator accounts; nobody can change their own role or deactivate themselves; the last active Administrator cannot be removed.

Managers and Supervisors see their own department under **My Team** (a Supervisor never sees a Manager). The Director sees everyone, read-only. Every Employee ID login has **My Profile**.

## Attendance Report (PDF)
Attendance > Attendance Report: pick From, To, Department and Employee (Search and Status narrow it further). **Download PDF** saves `attendance-report-YYYY-MM-DD.pdf`; **Print** opens the same A4 portrait PDF in a new tab with the print dialog (if the browser blocks the tab, the file is downloaded instead). The PDF has the company letterhead (name, address, phone, email from Organization > Company), one section per employee with a totals line, policy absent days merged in by date, an Overall Summary when more than one employee is included, and "Page X of Y" on every page. A report holds at most 2,000 records; when there are more, the screen and the PDF both say so. The PDF uses Helvetica, so Bangla text does not print.

## Reports and Audit Log
**Reports** (HR, Administrator and Director; other roles if given `reports.view` on Roles & Permissions, limited to their department): Attendance Summary (totals per employee for any period up to a year), Leave Report (requests in the period with totals per leave type) and Employee Report (staff list, headcount per department, who joined or left in a period). Each has **Export CSV** (opens in Excel) and **Print** (with the company letterhead). **Audit Log** (Administrator; others if given `audit.view`) lists every sign-in, change and approval, with date, action and search filters, Export CSV and Print.

## Biometric device (fingerprint)
Sign in as HR or Admin and open **Devices** in the menu. Add a device with its IP address and port (ZKTeco default 4370), then use **Test connection**, **Send all employees** and **Sync from device**. Director can view devices read-only; only Admin can remove a device.

The backend talks to the **real devices** by default (`DEVICE_MODE=real`).

Connecting the uFace 800 Plus:
1. Plug the terminal into the same network as the server PC and give it a fixed IP (on the terminal: Menu > COMM > Ethernet). Leave the port at 4370.
2. If a Comm Key (connection password) is set on the terminal, put the same number in `DEVICE_COMM_KEY` in `backend/.env`. 0 means none.
3. Check the link without the app, from `backend`: `npm run device:probe -- 192.168.1.201` (use the terminal's IP). It prints the model, serial, users and latest punches, and changes nothing on the device.
4. In **Devices**, add the device with that IP and port 4370, press **Test connection**, then **Sync from device**.
5. People already stored on the terminal but not in HRM appear as a count on the device's **Employees** tab. **Import from device** creates them as employees with a login (username and first password = their device user ID, changed at first sign-in) and links their earlier punches. It changes nothing on the device.

Punches are linked to employees by Device User ID (else Employee ID); leading zeros are ignored, so user `1` typed on the terminal is employee `001`. Unmatched IDs are listed in the sync message: set them as the employee's Device User ID and the next sync links the earlier punches too. Syncing again never stores a punch twice. **Send all employees** reuses the existing slot of anyone already on the terminal, so enrolled fingerprints, faces and device admin rights are kept.

`DEVICE_MODE=mock` switches to a built-in TEST terminal with invented punches (any IP starting with `192.0.2.` acts offline). Use it only for demos; the Devices page shows a clear "Mock mode" banner while it is on. The automated tests use it, plus a simulated ZKTeco terminal for the real driver.

## After pulling new code
From `backend`: stop `npm run start:dev`, then run `npm install`, `npx prisma migrate deploy` and `npm run start:dev`. Use `migrate deploy`, not `migrate dev`: it never resets the database and does not need the CREATEDB permission. If a command ever offers to reset the database, answer **no**.

From `frontend`: stop `npm run dev`, run `npm install`, then `npm run dev`. If the screen looks stale, delete the `frontend/.next` folder once and start again.

## Tests
The e2e tests sign in as the demo users, so run them only on a development database seeded with `SEED_DEMO=1` (not on the live server, where the demo users are turned off). Then, from `backend`: `npm run test:e2e`. It runs the login checks (every role, wrong passwords, role separation, change password, audit log) and the device checks (add/edit/remove, roles, test connection, push employees, sync punches without duplicates, offline device, audit log), plus organization, shift and employee checks (roles, temporary password, resign). Devices run against the mock driver and a simulated ZKTeco terminal on localhost. It restores the demo password and removes its own test data afterwards.

## Project documents
`plan.md` (scope and plan), `task.md` (tasks per module), `tracker.md` (progress log), `AGENTS.md` (rules for contributors and AI agents), `AI_WORKFLOW.md`.
