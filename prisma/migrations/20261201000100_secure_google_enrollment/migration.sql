BEGIN;

ALTER TABLE "GoogleAuthRequest" ADD COLUMN "passwordConfirmedAt" TIMESTAMP(3);
ALTER TABLE "AuthIdentity"
  ADD COLUMN "pendingVerification" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pendingSessionId" TEXT,
  ADD CONSTRAINT "AuthIdentity_pending_enrollment" CHECK ("pendingVerification" OR "pendingSessionId" IS NULL);
CREATE UNIQUE INDEX "AuthIdentity_pendingSessionId_key" ON "AuthIdentity"("pendingSessionId");
ALTER TABLE "AuthIdentity" ADD CONSTRAINT "AuthIdentity_pendingSessionId_fkey"
  FOREIGN KEY ("pendingSessionId") REFERENCES "Session"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Legacy passwordless Google signups must reauthenticate before they can
-- complete enrollment. For accounts already recovered through email, remove
-- the provider binding that had never proven ownership of the mailbox.
UPDATE "AuthIdentity" a SET "pendingVerification" = true
FROM "User" u
WHERE a."userId" = u."id" AND a."provider" = 'google'
  AND NOT u."emailVerified" AND u."passwordHash" IS NULL;

DELETE FROM "AuthIdentity" a USING "User" u
WHERE a."userId" = u."id" AND a."provider" = 'google'
  AND NOT u."emailVerified" AND u."passwordHash" IS NOT NULL;

COMMIT;
