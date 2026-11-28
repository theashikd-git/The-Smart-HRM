-- CreateEnum
CREATE TYPE "LeaveKind" AS ENUM ('STANDARD', 'COMPENSATORY', 'MATERNITY', 'UNPAID');

-- CreateEnum
CREATE TYPE "ApproverType" AS ENUM ('REPORTS_TO', 'USER');

-- CreateEnum
CREATE TYPE "DayPart" AS ENUM ('FULL', 'FIRST_HALF', 'SECOND_HALF');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "LeaveType" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "kind" "LeaveKind" NOT NULL DEFAULT 'STANDARD',
    "isPaid" BOOLEAN NOT NULL DEFAULT true,
    "requiresDocument" BOOLEAN NOT NULL DEFAULT false,
    "allowHalfDay" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeavePolicy" (
    "id" SERIAL NOT NULL,
    "leaveTypeId" INTEGER NOT NULL,
    "category" "LeaveCategory" NOT NULL,
    "daysPerYear" DECIMAL(5,1) NOT NULL,
    "carryForward" BOOLEAN NOT NULL DEFAULT false,
    "maxCarryForward" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeavePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveApprovalTier" (
    "id" SERIAL NOT NULL,
    "departmentId" INTEGER NOT NULL,
    "level" INTEGER NOT NULL,
    "type" "ApproverType" NOT NULL,
    "userId" INTEGER,

    CONSTRAINT "LeaveApprovalTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "leaveTypeId" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "dayPart" "DayPart" NOT NULL DEFAULT 'FULL',
    "days" DECIMAL(5,1) NOT NULL,
    "reason" TEXT NOT NULL,
    "overtimeDate" DATE,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "chain" JSONB NOT NULL DEFAULT '[]',
    "currentLevel" INTEGER NOT NULL DEFAULT 1,
    "filedById" INTEGER NOT NULL,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "cancelReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveAction" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "level" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_name_key" ON "LeaveType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveType_code_key" ON "LeaveType"("code");

-- CreateIndex
CREATE UNIQUE INDEX "LeavePolicy_leaveTypeId_category_key" ON "LeavePolicy"("leaveTypeId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveApprovalTier_departmentId_level_key" ON "LeaveApprovalTier"("departmentId", "level");

-- CreateIndex
CREATE INDEX "LeaveRequest_employeeId_startDate_idx" ON "LeaveRequest"("employeeId", "startDate");

-- CreateIndex
CREATE INDEX "LeaveRequest_status_idx" ON "LeaveRequest"("status");

-- CreateIndex
CREATE INDEX "LeaveAction_requestId_idx" ON "LeaveAction"("requestId");

-- AddForeignKey
ALTER TABLE "LeavePolicy" ADD CONSTRAINT "LeavePolicy_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveApprovalTier" ADD CONSTRAINT "LeaveApprovalTier_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveAction" ADD CONSTRAINT "LeaveAction_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "LeaveRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Default leave types and a starting leave policy (HR can change both on the Leave Policy screen).
INSERT INTO "LeaveType" ("name", "code", "kind", "isPaid", "requiresDocument", "allowHalfDay", "updatedAt") VALUES
  ('Casual', 'CL', 'STANDARD', true, false, true, CURRENT_TIMESTAMP),
  ('Sick', 'SL', 'STANDARD', true, false, true, CURRENT_TIMESTAMP),
  ('Annual', 'AL', 'STANDARD', true, false, false, CURRENT_TIMESTAMP),
  ('Compensatory', 'CPL', 'COMPENSATORY', true, false, true, CURRENT_TIMESTAMP),
  ('Maternity', 'ML', 'MATERNITY', true, true, false, CURRENT_TIMESTAMP),
  ('Unpaid', 'UL', 'UNPAID', false, false, true, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

INSERT INTO "LeavePolicy" ("leaveTypeId", "category", "daysPerYear", "carryForward", "maxCarryForward", "updatedAt")
SELECT t."id", v.cat::"LeaveCategory", v.days, v.carry, v.maxc, CURRENT_TIMESTAMP
FROM (VALUES
  ('Casual', 'PERMANENT', 10, false, 0), ('Sick', 'PERMANENT', 14, false, 0), ('Annual', 'PERMANENT', 20, true, 10), ('Maternity', 'PERMANENT', 112, false, 0),
  ('Casual', 'PROVISION', 5, false, 0), ('Sick', 'PROVISION', 7, false, 0),
  ('Casual', 'CONTRACTUAL', 10, false, 0), ('Sick', 'CONTRACTUAL', 14, false, 0),
  ('Sick', 'TRIAL', 3, false, 0)
) AS v(name, cat, days, carry, maxc)
JOIN "LeaveType" t ON t."name" = v.name
ON CONFLICT DO NOTHING;
