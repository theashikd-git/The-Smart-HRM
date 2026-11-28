-- Plan 3.2: employment type (Full time ...) and leave category (Permanent ...)
-- are two different fields. The earlier "EmploymentType" values were leave
-- categories, so they are kept and renamed, not lost.
ALTER TYPE "EmploymentType" RENAME TO "LeaveCategory";
ALTER TABLE "Employee" RENAME COLUMN "employmentType" TO "leaveCategory";
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN');
ALTER TABLE "Employee"
  ADD COLUMN "employmentType" "EmploymentType" NOT NULL DEFAULT 'FULL_TIME',
  ADD COLUMN "trialEndDate" DATE,
  ADD COLUMN "policyExemptUntil" DATE,
  ADD COLUMN "policyExemptReason" TEXT;

-- Plan 3.3: department head; company code, time zone, office hours, working days
ALTER TABLE "Department" ADD COLUMN "managerId" INTEGER;
ALTER TABLE "Department" ADD CONSTRAINT "Department_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Company"
  ADD COLUMN "code" TEXT,
  ADD COLUMN "timeZone" TEXT,
  ADD COLUMN "officeStart" TEXT,
  ADD COLUMN "officeEnd" TEXT,
  ADD COLUMN "workingDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- Plan 3.4: a shift can belong to one department, or be general
ALTER TABLE "Shift" ADD COLUMN "departmentId" INTEGER;
ALTER TABLE "Shift" ADD COLUMN "overtimeAfterMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
