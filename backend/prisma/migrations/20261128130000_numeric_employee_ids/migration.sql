-- Employee IDs become numbers only: EMP001 -> 001.
-- Data-only migration: no table is dropped or reset. Rows whose new ID is
-- already taken are left as they are.
UPDATE "User" u
SET "employeeId" = substring(u."employeeId" from 4)
WHERE u."employeeId" ~ '^EMP[0-9]+$'
  AND NOT EXISTS (SELECT 1 FROM "User" x WHERE x."employeeId" = substring(u."employeeId" from 4));

-- Punches already pulled from a device keep pointing at the same person.
UPDATE "DevicePunch" p
SET "deviceUserId" = substring(p."deviceUserId" from 4)
WHERE p."deviceUserId" ~ '^EMP[0-9]+$'
  AND NOT EXISTS (
    SELECT 1 FROM "DevicePunch" x
    WHERE x."deviceId" IS NOT DISTINCT FROM p."deviceId"
      AND x."deviceUserId" = substring(p."deviceUserId" from 4)
      AND x."punchTime" = p."punchTime"
  );
