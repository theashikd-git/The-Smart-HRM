-- CreateEnum
CREATE TYPE "RosterState" AS ENUM ('ACTIVE', 'PENDING', 'REMOVAL_PENDING');

-- CreateTable
CREATE TABLE "RosterEntry" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "shiftId" INTEGER,
    "isOff" BOOLEAN NOT NULL DEFAULT false,
    "state" "RosterState" NOT NULL DEFAULT 'ACTIVE',
    "prevExists" BOOLEAN NOT NULL DEFAULT false,
    "prevShiftId" INTEGER,
    "prevIsOff" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "requestedById" INTEGER,
    "requestedAt" TIMESTAMP(3),
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RosterEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RosterEntry_date_idx" ON "RosterEntry"("date");

-- CreateIndex
CREATE INDEX "RosterEntry_state_idx" ON "RosterEntry"("state");

-- CreateIndex
CREATE UNIQUE INDEX "RosterEntry_employeeId_date_key" ON "RosterEntry"("employeeId", "date");

-- AddForeignKey
ALTER TABLE "RosterEntry" ADD CONSTRAINT "RosterEntry_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RosterEntry" ADD CONSTRAINT "RosterEntry_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

