-- Roles & Permissions: overrides of the built-in permission defaults per role
CREATE TABLE "RolePermission" (
    "role" "Role" NOT NULL,
    "permission" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" INTEGER,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("role","permission")
);
