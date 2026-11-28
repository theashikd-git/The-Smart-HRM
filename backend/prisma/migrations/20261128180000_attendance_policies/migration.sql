-- CreateEnum
CREATE TYPE "PolicyKind" AS ENUM ('GRACE', 'LATE');

-- CreateEnum
CREATE TYPE "WindowUnit" AS ENUM ('DAYS', 'WEEKS', 'MONTHS');

-- CreateEnum
CREATE TYPE "ResetMode" AS ENUM ('WINDOW', 'EVERY_N_DAYS', 'NEVER');

-- CreateTable
CREATE TABLE "AttendancePolicy" (
    "id" SERIAL NOT NULL,
    "seriesId" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "kind" "PolicyKind" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "windowUnit" "WindowUnit" NOT NULL DEFAULT 'MONTHS',
    "windowLength" INTEGER NOT NULL DEFAULT 1,
    "freeCount" INTEGER NOT NULL DEFAULT 0,
    "perAbsent" INTEGER NOT NULL DEFAULT 3,
    "resetMode" "ResetMode" NOT NULL DEFAULT 'WINDOW',
    "resetDays" INTEGER,
    "appliesToAll" BOOLEAN NOT NULL DEFAULT true,
    "departmentIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "designationIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "employeeIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "exceptEmployeeIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendancePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyAbsence" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "policyId" INTEGER NOT NULL,
    "kind" "PolicyKind" NOT NULL,
    "date" DATE NOT NULL,
    "arrivalDates" DATE[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PolicyAbsence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AttendancePolicy_kind_isActive_idx" ON "AttendancePolicy"("kind", "isActive");

-- CreateIndex
CREATE INDEX "PolicyAbsence_date_idx" ON "PolicyAbsence"("date");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyAbsence_employeeId_policyId_date_key" ON "PolicyAbsence"("employeeId", "policyId", "date");

-- AddForeignKey
ALTER TABLE "PolicyAbsence" ADD CONSTRAINT "PolicyAbsence_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyAbsence" ADD CONSTRAINT "PolicyAbsence_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "AttendancePolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

