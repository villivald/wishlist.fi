import { publicLists, visibleLists } from "@/features/discovery/service/access";
import type { Prisma } from "@/generated/prisma/client";

export const manageableLists = (userId: string): Prisma.WishlistWhereInput => ({
  archivedAt: null,
  memberships: {
    some: { userId, role: "ADMIN", user: { emailVerified: true } },
  },
});

const listAccess = (
  userId: string | null,
  publicAccess: Prisma.WishlistWhereInput,
): Prisma.WishlistWhereInput => ({
  archivedAt: null,
  OR: [
    publicAccess,
    ...(userId
      ? [
          manageableLists(userId),
          {
            publication: "PUBLISHED" as const,
            memberships: { some: { userId, user: { emailVerified: true } } },
          },
        ]
      : []),
  ],
});

export const readableLists = (userId: string | null) =>
  listAccess(userId, visibleLists(userId));

// Only for the exact wish of an active reservation. A block does not end
// participation, but losing private membership or publication still matters.
export const commitmentLists = (userId: string) =>
  listAccess(userId, publicLists);

export const ownerContact = (viewerId: string | null) => ({
  _count: {
    select: {
      blockedBy: { where: { blockerId: viewerId ?? "" } },
      blocks: { where: { blockedId: viewerId ?? "" } },
    },
  },
});

export function canInteractWithOwner(
  owner: { _count: { blockedBy: number; blocks: number } } | null,
) {
  return !owner?._count.blockedBy && !owner?._count.blocks;
}
