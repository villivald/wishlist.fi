import { checkPublication } from "@/features/moderation/service/posting";
import { requirePremium } from "@/features/premium/service/entitlements";
import { listAccess } from "@/features/wishlist/list-access";
import { endListReservations } from "@/features/wishlist/service/reservation-review";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockSharing, requireAdmin, SharingError } from "./access";
import { listAccessChangeSchema } from "./schemas";

export const setListAccess = async (
  userId: string,
  sessionId: string,
  listId: string,
  input: unknown,
) => {
  return prisma.$transaction((tx) =>
    setListAccessInTransaction(tx, userId, sessionId, listId, input),
  );
};

export async function setListAccessInTransaction(
  tx: Prisma.TransactionClient,
  userId: string,
  sessionId: string,
  listId: string,
  input: unknown,
) {
  const data = listAccessChangeSchema.parse(input);
  const { list, role } = await lockSharing(tx, userId, sessionId, listId);
  requireAdmin(role);
  if (data.expectedAccess && data.expectedAccess !== listAccess(list))
    throw new SharingError(
      "List access changed. Refresh this page and review it before continuing.",
    );
  if (data.access === "PRIVATE" && list.visibility !== "PRIVATE")
    await requirePremium(list.ownerId!, tx);
  if (
    (data.access === "PUBLIC" && listAccess(list) !== "PUBLIC") ||
    (data.access === "PRIVATE" && list.publication === "DRAFT")
  )
    await checkPublication(tx, userId, listId, data.access);
  const endedReservations =
    data.access === "HIDDEN"
      ? await endListReservations(tx, listId, data.confirmedReservationIds)
      : 0;
  // Keep the saved audience when hiding. Visible choices update both fields atomically.
  await tx.wishlist.update({
    where: { id: listId },
    data:
      data.access === "HIDDEN"
        ? { publication: "DRAFT" }
        : { publication: "PUBLISHED", visibility: data.access },
  });
  return { endedReservations };
}
