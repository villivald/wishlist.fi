import { manageableLists } from "@/features/wishlist/service/access";
import type { Prisma } from "@/generated/prisma/client";

// Only the new mobile list is eligible during its 24-hour save window.
// A website list with the same title and settings must stay read-only.
export async function canAddOwnerWish(
  db: Prisma.TransactionClient,
  userId: string,
  listId: string,
) {
  const receipt = await db.mobileOperation.findFirst({
    where: {
      userId,
      kind: "list",
      listId,
      resultId: listId,
      expiresAt: { gt: new Date() },
    },
    select: { listId: true },
  });
  if (!receipt) return false;
  return !!(await db.wishlist.findFirst({
    where: {
      id: listId,
      ownerId: userId,
      publication: "PUBLISHED",
      visibility: "PRIVATE",
      reservationsEnabled: false,
      AND: manageableLists(userId),
      memberships: { none: { userId: { not: userId } } },
      invitations: { none: {} },
      guestLinks: { none: {} },
    },
    select: { id: true },
  }));
}
