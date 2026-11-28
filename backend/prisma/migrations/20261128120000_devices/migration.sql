-- CreateEnum
CREATE TYPE "DeviceStatus" AS ENUM ('UNKNOWN', 'ONLINE', 'OFFLINE');

-- CreateTable
CREATE TABLE "Device" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 4370,
    "location" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "status" "DeviceStatus" NOT NULL DEFAULT 'UNKNOWN',
    "serialNumber" TEXT,
    "deviceModel" TEXT,
    "firmware" TEXT,
    "userCount" INTEGER,
    "logCount" INTEGER,
    "lastSeenAt" TIMESTAMP(3),
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevicePunch" (
    "id" SERIAL NOT NULL,
    "deviceId" INTEGER,
    "deviceUserId" TEXT NOT NULL,
    "userId" INTEGER,
    "punchTime" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'DEVICE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DevicePunch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceLog" (
    "id" SERIAL NOT NULL,
    "deviceId" INTEGER,
    "action" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "message" TEXT,
    "records" INTEGER,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "triggeredById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Device_ipAddress_port_key" ON "Device"("ipAddress", "port");

-- CreateIndex
CREATE INDEX "DevicePunch_punchTime_idx" ON "DevicePunch"("punchTime");

-- CreateIndex
CREATE INDEX "DevicePunch_userId_idx" ON "DevicePunch"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "DevicePunch_deviceId_deviceUserId_punchTime_key" ON "DevicePunch"("deviceId", "deviceUserId", "punchTime");

-- CreateIndex
CREATE INDEX "DeviceLog_deviceId_createdAt_idx" ON "DeviceLog"("deviceId", "createdAt");

-- CreateIndex
CREATE INDEX "DeviceLog_action_idx" ON "DeviceLog"("action");

-- AddForeignKey
ALTER TABLE "DevicePunch" ADD CONSTRAINT "DevicePunch_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevicePunch" ADD CONSTRAINT "DevicePunch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceLog" ADD CONSTRAINT "DeviceLog_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceLog" ADD CONSTRAINT "DeviceLog_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

