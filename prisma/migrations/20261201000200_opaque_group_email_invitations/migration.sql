BEGIN;

ALTER TABLE "ReservationParticipant"
  ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN "inviteEmail" VARCHAR(254),
  ADD COLUMN "emailProcessedAt" TIMESTAMP(3),
  ADD CONSTRAINT "ReservationParticipant_invitation_target" CHECK (
    ("userId" IS NULL AND "inviteEmail" IS NOT NULL AND "status" IN ('PENDING', 'DECLINED', 'REVOKED'))
    OR ("userId" IS NOT NULL AND "inviteEmail" IS NULL)
  );
CREATE UNIQUE INDEX "ReservationParticipant_reservationId_inviteEmail_key"
  ON "ReservationParticipant"("reservationId", "inviteEmail");
CREATE INDEX "ReservationParticipant_inviteEmail_status_createdAt_idx"
  ON "ReservationParticipant"("inviteEmail", "status", "createdAt");
CREATE INDEX "ReservationParticipant_emailProcessedAt_expiresAt_idx"
  ON "ReservationParticipant"("emailProcessedAt", "expiresAt");

-- Older pending rows do not record whether the organizer used an address or a profile.
DELETE FROM "ReservationParticipant" WHERE "status" = 'PENDING';

CREATE OR REPLACE FUNCTION reconcile_reservation_groups(list_id TEXT, excluded_user TEXT DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE current_reservation RECORD; successor TEXT;
BEGIN
  PERFORM 1 FROM "Wishlist" WHERE "id" = list_id FOR UPDATE;
  UPDATE "ReservationParticipant" p SET "status" = 'REVOKED'
  FROM "Reservation" r, "Wish" w, "Wishlist" l
  WHERE p."reservationId" = r."id" AND r."wishId" = w."id" AND w."wishlistId" = l."id"
    AND l."id" = list_id AND r."endedAt" IS NULL AND p."userId" IS NOT NULL AND p."status" IN ('PENDING', 'ACCEPTED')
    AND (p."userId" = excluded_user OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = p."userId" AND u."emailVerified")
      OR (l."visibility" = 'PRIVATE' AND NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."wishlistId" = l."id" AND m."userId" = p."userId")));
  FOR current_reservation IN
    SELECT r."id", r."groupEnabled", l."publication", l."archivedAt", w."hidden", w."fulfilledAt"
    FROM "Reservation" r JOIN "Wish" w ON w."id" = r."wishId" JOIN "Wishlist" l ON l."id" = w."wishlistId"
    WHERE l."id" = list_id AND r."endedAt" IS NULL AND (
      l."archivedAt" IS NOT NULL OR l."publication" = 'DRAFT' OR w."hidden" OR w."fulfilledAt" IS NOT NULL
      OR r."userId" = excluded_user OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = r."userId" AND u."emailVerified")
      OR (l."visibility" = 'PRIVATE' AND NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."wishlistId" = l."id" AND m."userId" = r."userId")))
    ORDER BY r."id"
  LOOP
    successor := NULL;
    IF current_reservation."groupEnabled" AND current_reservation."publication" = 'PUBLISHED' AND current_reservation."archivedAt" IS NULL AND NOT current_reservation."hidden" AND current_reservation."fulfilledAt" IS NULL THEN
      SELECT p."userId" INTO successor FROM "ReservationParticipant" p
      WHERE p."reservationId" = current_reservation."id" AND p."status" = 'ACCEPTED'
      ORDER BY p."acceptedAt", p."id" LIMIT 1;
    END IF;
    IF successor IS NOT NULL THEN
      UPDATE "Reservation" SET "userId" = successor WHERE "id" = current_reservation."id";
      UPDATE "ReservationParticipant" SET "status" = 'LEFT' WHERE "reservationId" = current_reservation."id" AND "userId" = successor;
      -- Pending invitations were issued by the previous coordinator. Do not
      -- silently substitute a different inviter or revive them after transfer.
      UPDATE "ReservationParticipant" SET "status" = 'REVOKED' WHERE "reservationId" = current_reservation."id" AND ("status" = 'PENDING' OR ("userId" IS NULL AND "status" = 'DECLINED'));
    ELSE
      UPDATE "Reservation" SET "endedAt" = GREATEST(clock_timestamp(), "createdAt") WHERE "id" = current_reservation."id";
    END IF;
  END LOOP;
END;
$$;

COMMIT;
