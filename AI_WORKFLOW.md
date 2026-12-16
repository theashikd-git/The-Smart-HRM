AI WORKFLOW — SMART HRM
1. Purpose

This document defines how AI assistants collaborate on the Smart HRM project.

AI must follow this workflow throughout the project. The owner (X-Pie) has final authority over requirements, architecture, implementation, and approvals.

2. Source of Truth
The approved proposal PDF is the only source of functional and business requirements.
Do not invent requirements, business rules, workflows, or features.
If information is missing or unclear, mark it as TBD.
Ask the owner for clarification when a decision affects implementation.
Do not assume that common HRM features are automatically required.
3. Project Planning Documents

AI must read and follow these documents before making changes:

plan.md — Overall project plan and module build order.
task.md — Detailed implementation tasks.
tracker.md — Development progress history.
AGENTS.md — Project-specific development instructions.
AI_WORKFLOW.md — AI collaboration and development rules.
README.md — Setup, run, demo users and test instructions.
USER_CREATION.md — How logins, roles and permissions work in the code.
Approved proposal PDF — Functional requirements and business rules.

Keep these documents consistent with the actual project implementation.

4. Owner Approval Gate
Present the proposed module build order to the owner (X-Pie).
Explain the purpose and dependencies of each module.
Wait for explicit approval before implementing modules.
Do not independently change the approved module order.
Any major architectural or requirement change requires owner approval.

No module implementation begins without approval.

5. Module Development Workflow

Complete one module at a time.

For every module, follow this sequence:

Step 1: Task Preparation

Add the module's tasks to task.md, divided into:

Database
Backend
Frontend
Roles and Permissions
Testing
Step 2: Database
Review the approved database requirements.
Design the necessary Prisma models and relationships.
Follow existing database conventions.
Avoid unnecessary schema changes.
Run migrations and verify the database.
Step 3: Backend
Implement the required NestJS services and controllers.
Follow existing authentication and authorization patterns.
Validate inputs and handle errors properly.
Implement only approved business logic.
Test the relevant API endpoints.
Step 4: Frontend
Implement the approved user interface.
Follow the existing Next.js architecture and design conventions.
Integrate the required backend APIs.
Include loading, error, and success states.
Verify responsive behavior.
Step 5: Roles and Permissions
Implement only the roles and permissions defined in the approved requirements.
Enforce authorization on the backend.
Ensure users cannot access unauthorized resources.
Verify role-specific functionality.
Step 6: Testing and Verification
Test database operations.
Test backend endpoints.
Test frontend functionality.
Test authentication and permissions where applicable.
Check for TypeScript and build errors.
Fix implementation-related issues before marking tasks complete.
6. Git and Commit Rules
Git author name must be X-Pie.
Never backdate commits.
Never rewrite existing Git history.
Never use force push without explicit owner authorization.
Do not delete existing project functionality without approval.
Do not modify unrelated modules during implementation.
Use small, meaningful commits.
Follow this commit message convention:

feat(module): description

Other conventions:

fix(module): description
docs(module): description
refactor(module): description
test(module): description
Never commit actual .env files, passwords, API keys, JWT secrets, or database credentials.
Preserve existing repository history and project files.
7. Progress Tracking

After completing each implementation step:

Update the corresponding completed tasks in task.md.
Add a progress entry to tracker.md.
Include:
Date
Module
Work completed
Responsible person or contributor
Ensure documentation reflects the actual implementation.
Never mark incomplete work as completed.
8. Existing Code Protection
Inspect existing code before modifying it.
Reuse existing services, components, utilities, and patterns where appropriate.
Do not unnecessarily restructure the project.
Do not overwrite existing working functionality.
Do not remove dependencies without checking their usage.
Do not introduce new technologies or infrastructure without approval.
Preserve the existing Node.js and PostgreSQL development environment.
No Docker, Dockerfiles, Docker Compose, or Docker-based setup.
Ask before making changes that could affect existing modules or database data.
9. Security Rules
Never expose passwords, tokens, secrets, or private credentials.
Keep environment variables in ignored .env files.
Provide safe example environment files containing placeholders only.
Validate and sanitize user input.
Enforce authentication and authorization on protected backend endpoints.
Follow secure password handling practices.
Never bypass existing security controls to simplify development.
10. Communication Rules

After completing each module, report in two lines:

Built: Briefly describe what was implemented.

Test: Explain how the owner can test and verify it.

Then stop.

Wait until the owner explicitly says:

next

Do not begin the next module automatically.

If blocked by missing requirements, technical issues, or unresolved decisions, explain the issue and wait for owner instructions.

11. README Documentation

Maintain the root README.md with:

Project overview
Technology stack
Prerequisites
Installation and setup
Environment configuration
Database setup and migrations
Seed instructions
Development commands
Testing instructions
Project folder structure
User roles and permissions

Keep setup instructions consistent with the actual project.

The project uses local Node.js and PostgreSQL. Do not introduce Docker instructions.

12. Final Human Review
The owner reviews every completed module.
The owner verifies functionality before approving the next module.
AI must address review feedback before continuing.
Do not consider a module complete until the owner accepts it.
Final project completion requires owner review and approval.
13. Final Authority

The owner (X-Pie) has final authority over:

Requirements
Module order
Architecture
Database design
Business logic
UI and UX decisions
Security decisions
Feature acceptance
Final project delivery

Golden Rule: Plan → Approve → Build → Test → Track → Report → Wait for "next".

Build Smart HRM systematically, preserve existing functionality, follow approved requirements, and never proceed beyond the owner's authorization.

14. Owner Decisions Log (keep in step with task.md and tracker.md)

- 2026-11-30 Dashboard: one dashboard per portal (HR/Admin, Director read-only, Manager/Supervisor team, Employee self), scoped in the backend.
- 2026-11-30 Dashboard spacing: wider content area (up to 1600px), tighter padding, charts drawn at their real width.
- 2026-11-30 Employee logins: adding an employee creates the login automatically; username and first password are both the Employee ID; the password must be changed at first sign-in (enforced by a backend guard) and cannot be the Employee ID.
- 2026-11-30 Users & Roles: HR/Admin manage every login account; HR/Admin accounts are created there (new or linked to an employee), other roles through Add employee; only an Administrator manages Administrator accounts; every new or reset account must change its temporary password first.
- 2026-11-30 User creation rules confirmed (see USER_CREATION.md): role name DIRECTOR; HR/Admin sign in with email; their first password is generated and temporary; an employee and their login are saved together or not at all; users are turned off, never deleted.
- 2026-12-01 Attendance Report PDF: filters From/To/Department/Employee; at most 2,000 records per report with a visible warning when cut off; A4 portrait PDF built in the browser with jsPDF (Helvetica, so Bangla text does not render); Print and Download PDF share one builder; no company logo yet because Organization > Company has no logo field.
- 2026-12-02 Roles & Permissions: an Administrator sets per role what it may view and do in each module; enforced in the backend; Administrators always keep every permission; defaults equal the earlier fixed access.
- 2026-12-06 Demo users: the six seed accounts are turned off on the live server (not deleted, history kept); the seed creates them only with SEED_DEMO=1, for development and e2e tests.
- 2026-12-06 Administrator access: `npm run admin:access -- <email> "Full Name"` creates the first real Administrator or gives an existing one a new temporary password (changed at first sign-in, audited).
- 2026-12-06 Users & Roles: Add user has no username field, only Role, Full name and Email; emails are stored trimmed and lower-case, with a warning for common domain typos; HR/Admin accounts always keep an email.
- 2026-12-06 Role and scope rules: only an Administrator acts on an Administrator (account or employee profile); every employee action follows the actor's department scope; nobody changes their own role, resets their own password or resigns themselves; the last active Administrator stays; attendance corrections are applied once and never decided by the person who asked; a day holds at most a morning and an afternoon half-day leave; employee page buttons follow their own permissions.
- 2026-12-16 Bug sweep: every approval (leave, attendance correction, roster) is applied at most once and never by the person who asked; a Manager or Supervisor given an approve permission only decides inside their own department; dates must be YYYY-MM-DD; CSV exports never contain live spreadsheet formulas.
