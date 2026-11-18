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
| Employee Login | `EMP001` | Director |
| Employee Login | `EMP002` | Manager |
| Employee Login | `EMP003` | Supervisor |
| Employee Login | `EMP004` | Employee |

HR and Admin log in with email and password. Everyone else logs in with Employee ID and password.

## Tests
With the database seeded, from `backend`: `npm run test:e2e` (checks login for every role, wrong passwords, role separation, change password and the audit log; it restores the demo password afterwards).

## Project documents
`plan.md` (scope and plan), `task.md` (tasks per module), `tracker.md` (progress log), `AGENTS.md` (rules for contributors and AI agents), `AI_WORKFLOW.md`.
