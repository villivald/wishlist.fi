CREATE TYPE "SessionChannel" AS ENUM ('WEB', 'MOBILE');

ALTER TABLE "Session" ADD COLUMN "channel" "SessionChannel" NOT NULL DEFAULT 'WEB';
