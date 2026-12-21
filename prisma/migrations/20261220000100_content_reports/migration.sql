CREATE TABLE "ContentReport" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reporterId" TEXT,
    "kind" VARCHAR(16) NOT NULL,
    "targetId" VARCHAR(128) NOT NULL,
    "reason" VARCHAR(24) NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "ContentReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContentReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "ContentReport_reporterId_kind_targetId_idx" ON "ContentReport"("reporterId", "kind", "targetId");
CREATE INDEX "ContentReport_resolvedAt_createdAt_idx" ON "ContentReport"("resolvedAt", "createdAt");
