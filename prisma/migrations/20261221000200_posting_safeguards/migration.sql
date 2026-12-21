ALTER TABLE "User"
  ADD COLUMN "postingRulesVersion" INTEGER,
  ADD COLUMN "postingRulesAcceptedAt" TIMESTAMP(3),
  ADD CONSTRAINT "User_posting_rules_pair" CHECK (
    ("postingRulesVersion" IS NULL) = ("postingRulesAcceptedAt" IS NULL)
  );

ALTER TABLE "Media"
  ADD COLUMN "uploadHash" CHAR(64),
  ADD COLUMN "storedHash" CHAR(64);

CREATE TABLE "RestrictedImage" (
    "hash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RestrictedImage_pkey" PRIMARY KEY ("hash")
);
