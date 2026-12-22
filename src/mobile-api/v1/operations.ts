import { createHash } from "node:crypto";
import type { z } from "zod";
import { lockUser } from "@/features/auth/service/security";
import { lockReservationMail } from "@/features/reservation/service/reservations";
import { readableWishes } from "@/features/wish/service/access";
import { manageableLists } from "@/features/wishlist/service/access";
import { lockWishlist } from "@/features/wishlist/service/lock";
import type { MobileOperation, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { mobileAccess } from "./access";
import { changeKind, receipt, retryWindow } from "./changes";
import { operationKey } from "./contracts";
import { ApiError, creationEndpoint, deviceSession, json } from "./http";

export async function operationActor(request: Request) {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const key = operationKey.safeParse(request.headers.get("idempotency-key"));
  if (!key.success) throw new ApiError(400, "invalid_request");
  return {
    userId: user.id,
    sessionId: session.id,
    key: key.data.toLowerCase(),
  };
}
type Actor = Awaited<ReturnType<typeof operationActor>>;
type Tx = Prisma.TransactionClient;
type Result = { id: string; emailId?: string };
type Change = {
  kind: z.infer<typeof changeKind>;
  listId?: string;
  wishId?: string;
  reservationId?: string;
  input: unknown;
  prepare?: () => Promise<string>;
  run: (tx: Tx, imageId: string | null) => Promise<Result>;
};

async function checkResult(tx: Tx, row: MobileOperation) {
  const { kind, userId, listId, wishId, resultId: id } = row;
  if (row.expiresAt.getTime() <= Date.now())
    throw new ApiError(409, "stale_version");
  await lockWishlist(tx, listId);
  const accessible =
    kind === "list"
      ? await tx.wishlist.findFirst({
          where: { id, ownerId: userId, ...manageableLists(userId) },
          select: { id: true },
        })
      : kind === "wish"
        ? await tx.wish.findFirst({
            where: {
              id,
              wishlistId: listId,
              authorId: userId,
              wishlist: manageableLists(userId),
            },
            select: { id: true },
          })
        : kind === "revoke"
          ? await tx.reservation.findFirst({
              where: {
                id,
                wishId: wishId ?? "",
                endedAt: { not: null },
                wish: { wishlistId: listId, wishlist: manageableLists(userId) },
              },
              select: { id: true },
            })
          : await tx.reservation.findFirst({
              where: {
                id,
                userId,
                wishId: wishId ?? "",
                groupEnabled: false,
                endedAt: kind === "cancel" ? { not: null } : null,
                wish: { wishlistId: listId, ...readableWishes(userId, true) },
              },
              select: { id: true },
            });
  if (!accessible) throw new ApiError(409, "unavailable");
  return receipt.parse({ kind, listId, wishId, id });
}

async function current(tx: Tx, { userId, sessionId, key }: Actor) {
  await lockUser(tx, userId);
  const session = await tx.session.findFirst({
    where: {
      id: sessionId,
      channel: "MOBILE",
      userId,
      expiresAt: { gt: new Date() },
      user: { emailVerified: true },
    },
    select: { id: true },
  });
  if (!session) throw new ApiError(401, "session_required");
  return tx.mobileOperation.findUnique({
    where: { userId_key: { userId, key } },
  });
}
export const lookup = creationEndpoint(async (request) => {
  const actor = await operationActor(request);
  return json(
    await prisma.$transaction(async (tx) => {
      const row = await current(tx, actor);
      if (
        !row ||
        (mobileAccess().mode === "owner-create" &&
          row.kind !== "list" &&
          row.kind !== "wish")
      )
        throw new ApiError(404, "not_found");
      return checkResult(tx, row);
    }),
  );
});

// Serialize by the same account lock as the web service. Storage work stays
// outside the transaction. Unattached staged images expire via media cleanup.
export async function commit(actor: Actor, change: Change): Promise<Result> {
  const { userId, key } = actor;
  const { kind, listId, wishId, reservationId, input } = change;
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        kind === "cancel" ? "DELETE" : "POST",
        kind,
        listId,
        wishId,
        reservationId,
        input,
      ]),
    )
    .digest("hex");
  const replay = async (tx: Tx, row: MobileOperation) => {
    if (row.digest !== digest) throw new ApiError(409, "operation_conflict");
    return { id: (await checkResult(tx, row)).id };
  };
  if (change.prepare) {
    const prior = await prisma.$transaction(async (tx) => {
      const row = await current(tx, actor);
      return row ? replay(tx, row) : null;
    });
    if (prior) return prior;
  }
  const imageId = (await change.prepare?.()) ?? null;
  return prisma.$transaction(
    async (tx) => {
      // Acquire the reservation mail/deletion gate before taking a user lock.
      if (kind === "reserve") await lockReservationMail(tx);
      const row = await current(tx, actor);
      if (row) return replay(tx, row);
      const result = await change.run(tx, imageId);
      await tx.mobileOperation.create({
        data: {
          userId,
          key,
          kind,
          digest,
          listId: listId ?? result.id,
          wishId: kind === "wish" ? result.id : wishId,
          resultId: result.id,
          expiresAt: new Date(Date.now() + retryWindow),
        },
      });
      return result;
    },
    { timeout: 10000 },
  );
}
