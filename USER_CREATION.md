# Smart HRM — How Users Are Created

This describes the code in this repository as of 2026-12-06. Keep it in step with `task.md` when login or role rules change.

## Owner-confirmed rules (2026-11-30)
- The Director role is `DIRECTOR` (not `MANAGING_DIRECTOR`).
- HR and Admin sign in with their email, not a chosen username.
- Their password is a generated temporary one, changed at first sign-in.
- An employee and their login are saved together or not at all.
- Users are turned off, not deleted.

## 1. Data model

`User` table (`backend/prisma/schema.prisma`): `id`, `employeeId` (optional, unique; the username for Employee ID logins), `email` (optional, unique; the username for HR/Admin logins), `name`, `passwordHash` (bcrypt, 10 rounds), `role`, `isActive`, `mustChangePassword`, `createdAt`, `updatedAt`.

`Employee` (the HR profile) has a required, unique `userId`, so every employee always has exactly one login. HR/Admin accounts may exist without an employee profile.

Roles (`enum Role`): `EMPLOYEE`, `SUPERVISOR`, `MANAGER`, `HR`, `ADMIN`, `DIRECTOR`.

## 2. Two kinds of login

| Kind | Roles | Username | First password | Login endpoint |
|---|---|---|---|---|
| Employee ID login | EMPLOYEE, SUPERVISOR, MANAGER, DIRECTOR | Employee ID (numbers only, e.g. `005`) | The Employee ID, `mustChangePassword = true` | `POST /api/auth/login/employee` |
| Staff login | HR, ADMIN | Email | Generated temporary password (e.g. `Hrm-4827-kqxt`), `mustChangePassword = true` | `POST /api/auth/login/admin` |

Each endpoint only accepts its own kind: an HR/Admin account cannot sign in on the Employee Login tab and the other roles cannot sign in on the Administrator Login tab. The role sets are `EMPLOYEE_ID_ROLES` and `EMAIL_ROLES` in `backend/src/users/dto.ts`.

## 3. Ways a user gets created

### A. Automatically when HR adds an employee (main path)
`POST /api/employees` (ADMIN, HR) → `EmployeesService.create` creates the `User` and the `Employee` in one transaction, then pushes the person to the active devices.

- The form field **Employee role** sets the role: Employee (default), Supervisor, Manager or Director.
- The login uses `initialLogin(employeeId)`: password = Employee ID (hashed), `mustChangePassword = true`.
- If the login cannot be created, the employee is not created either (one transaction), so there is never an employee without a login. A device push failure does not undo the employee.
- The response returns the first password once so HR can hand it over.

### B. Users & Roles screen → Add user
`POST /api/users` (ADMIN, HR). Screen: `frontend/src/app/users/page.tsx`.

- **HR or Administrator**: the form asks only Role, Full name and Email (there is no username: the email is the sign-in name). Either a new account (full name + email) or **give an existing employee this access** (`employeeRecordId`). A linked employee keeps their profile and from then on signs in with the email on the Administrator Login tab. A generated temporary password is shown once.
- **Director, Manager, Supervisor or Employee**: the dialog has no username or password fields; it opens **Add employee** with that role already selected (`/employees/new?role=DIRECTOR`), because these roles need an employee profile (department, shift, device).
- Only an Administrator can create Administrator accounts (HR gets 403). Duplicate email gives 409. Emails are stored trimmed and lower-case (Administrator Login lower-cases too), and the screen warns about common domain typos such as `gmali.com` before saving.

### C. Import from device
`POST /api/devices/:id/users/import` (ADMIN, HR), button **Import N from device** on Devices → Employees tab. Everyone stored on the terminal who is not an employee in HRM yet becomes an employee with a login: Employee ID = the device user ID padded to 3 digits (`18` → `018`), first password = that Employee ID, `mustChangePassword = true`, role Employee, name from the device, hired date = their first punch. Nothing is written to the device (fingerprints and faces stay). Their earlier punches are linked and attendance is worked out again. Optional body `{ deviceUserIds: ["131"] }` imports only those. Device IDs that are not numbers only are skipped. Sign-in ignores leading zeros, so `18` also finds `018`.

### D. Reset password
- `POST /api/employees/:id/reset-password` (permission `employees.resetPassword`; never your own account, and only an Administrator resets an Administrator's profile) and `POST /api/users/:id/reset-password` (ADMIN, HR; HR cannot reset an Administrator, nobody resets their own) set a random temporary password with `mustChangePassword = true`, shown once.
- No self-healing is needed: an employee cannot exist without a login (see section 1).

## 4. After creation

- **First login:** while `mustChangePassword` is true, `TemporaryPasswordGuard` (global, backend) answers 403 on every route except `GET /api/auth/me` and `POST /api/auth/change-password`; the portal shows only the "Set your own password" screen. The new password must be at least 8 characters, differ from the current one, and not be the Employee ID. Success clears the flag.
- **Session:** the JWT carries `sub` and `role` and expires after `JWT_EXPIRES_IN` (default 8h). Every request reloads the user from the database, so deactivation or a role change takes effect at once.
- **Edit a user** (`PATCH /api/users/:id`, ADMIN, HR): name, email, role, active. Rules: HR cannot touch Administrator accounts or grant ADMIN; HR/Admin accounts must keep an email (an Employee ID login's email can be cleared); nobody changes their own role or deactivates themselves; the last active Administrator stays; accounts without an employee profile can only be HR/Admin; people with an employee profile are deactivated with **Resign** on the employee page (so attendance and devices stay in step). Employee ID roles can also be changed on the employee form, but not your own role, and HR/Admin access only on Users & Roles.
- **Employee profile actions** (edit, resign, reinstate, reset password): each follows its own permission and the actor's data scope (department; a Supervisor never sees a Manager). Only an Administrator acts on an Administrator's profile; nobody resigns or resets themselves; the last active Administrator cannot be resigned. The employee page shows only the buttons the user may use.
- **Delete:** there is no user delete. Accounts are deactivated (or the employee resigned) so history and the audit log stay intact.
- **Audit log:** `EMPLOYEE_CREATED`, `USER_CREATED`, `USER_UPDATED`, `LOGIN`, `LOGIN_FAILED`, `PASSWORD_CHANGED`, `PASSWORD_RESET`.

## 4b. Permissions
What each role may do is set on **Roles & Permissions** (Administrator only) and enforced by `PermissionsGuard` with `@Permission('module.action')` on every protected route. The catalog and defaults are in `backend/src/common/permissions.ts`; changes are stored in `RolePermission`. Administrators always hold every permission.

## 5. Key files

| What | File |
|---|---|
| Role enum, User and Employee models | `backend/prisma/schema.prisma` |
| Users & Roles logic and rules | `backend/src/users/users.service.ts` |
| Validation and role sets | `backend/src/users/dto.ts` |
| Auto-created login on new employee | `backend/src/employees/employees.service.ts` (`create`, `initialLogin`) |
| Temporary password generator | `backend/src/common/passwords.ts` |
| Login, change password | `backend/src/auth/auth.service.ts` |
| First-login guard | `backend/src/common/temp-password.guard.ts` |
| Permission check | `backend/src/permissions/permissions.guard.ts` + `@Permission()`, catalog in `backend/src/common/permissions.ts` |
| Users & Roles screen | `frontend/src/app/users/page.tsx` |
| Add employee (role preset) | `frontend/src/app/employees/new/page.tsx`, `frontend/src/components/employees/EmployeeForm.tsx` |
| Forced password change screen | `frontend/src/components/ForcePasswordChange.tsx` (shown by `AppShell.tsx`) |
| Menu per role | `frontend/src/lib/nav.ts` (`ROLE_INFO`) |
| Dashboard per role | `frontend/src/app/dashboard/page.tsx`, `frontend/src/components/dashboard/` |

## 6. Recipe to add another user type

1. Add the role to `enum Role` in `schema.prisma` and run a migration (`npx prisma migrate dev --name ...` while developing, `prisma migrate deploy` on the machine).
2. Decide the login kind: Employee ID login → add it to `EMPLOYEE_ID_ROLES` in `users/dto.ts` and `EMPLOYEE_ROLES` in `employees/dto.ts` (and `ROLES` in `EmployeeForm.tsx`); staff login → add it to `EMAIL_ROLES` and `ADMIN_ROLES` in `auth/auth.service.ts`.
3. Give it default permissions in `backend/src/common/permissions.ts` (the routes use `@Permission(...)`), and to the visibility rules in services (e.g. `EmployeesService.scope`).
4. Frontend: add it to `Role` in `lib/api.ts`, a menu and label in `ROLE_INFO` (`lib/nav.ts`), and the role lists in `app/users/page.tsx`.
5. Pick or build its dashboard in `app/dashboard/page.tsx`.

## Demo users
The seed script creates six demo accounts only when `SEED_DEMO=1` is set (development and e2e tests). `npm run demo:remove` turns them off (login disabled, demo employees resigned, audited, devices untouched), following the rule that users are turned off, never deleted. The first real Administrator comes from `npm run admin:access -- <email> "Full Name"`, which also gives an existing Administrator a new temporary password if they are locked out.
