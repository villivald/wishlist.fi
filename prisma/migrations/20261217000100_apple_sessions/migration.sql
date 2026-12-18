CREATE TABLE "AppleAuthRequest" (
    "stateHash" TEXT NOT NULL,
    "nonce" VARCHAR(43) NOT NULL,
    "locale" VARCHAR(2) NOT NULL,
    "sessionId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AppleAuthRequest_pkey" PRIMARY KEY ("stateHash")
);

CREATE INDEX "AppleAuthRequest_expiresAt_idx" ON "AppleAuthRequest"("expiresAt");

CREATE TABLE "AppleGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "ciphertext" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL,
    CONSTRAINT "AppleGrant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AppleGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AppleGrant_userId_key" ON "AppleGrant"("userId");
