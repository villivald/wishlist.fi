CREATE TABLE "MobileOperation" (
    "userId" TEXT NOT NULL,
    "key" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "listId" TEXT NOT NULL,
    "wishId" TEXT,
    "resultId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MobileOperation_pkey" PRIMARY KEY ("userId", "key"),
    CONSTRAINT "MobileOperation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "MobileOperation_expiresAt_idx" ON "MobileOperation"("expiresAt");
