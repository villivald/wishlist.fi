ALTER TABLE "User" ADD COLUMN "suspendedByReport" TEXT;
CREATE UNIQUE INDEX "User_suspendedByReport_key" ON "User"("suspendedByReport");

ALTER TABLE "ContentReport"
    ADD COLUMN "targetVersion" CHAR(64),
    ADD COLUMN "urgent" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "decision" VARCHAR(24),
    ADD COLUMN "reviewerId" TEXT,
    ADD COLUMN "releasedAt" TIMESTAMP(3),
    ADD COLUMN "releasedBy" TEXT;

UPDATE "ContentReport" SET "urgent" = true WHERE "reason" IN ('harassment', 'unsafe');
