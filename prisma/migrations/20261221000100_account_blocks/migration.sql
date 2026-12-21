CREATE TABLE "AccountBlock" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "sourceHash" CHAR(64) NOT NULL,
    CONSTRAINT "AccountBlock_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AccountBlock_distinct_accounts" CHECK ("blockerId" <> "blockedId"),
    CONSTRAINT "AccountBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AccountBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AccountBlock_blockerId_blockedId_key" ON "AccountBlock"("blockerId", "blockedId");
CREATE INDEX "AccountBlock_blockedId_blockerId_idx" ON "AccountBlock"("blockedId", "blockerId");
CREATE INDEX "AccountBlock_blockerId_id_idx" ON "AccountBlock"("blockerId", "id");
