import { contactableBy } from "@/features/moderation/service/contact";
import type { Prisma } from "@/generated/prisma/client";

export const publicLists = {
  publication: "PUBLISHED",
  visibility: "PUBLIC",
  archivedAt: null,
} satisfies Prisma.WishlistWhereInput;

export const publicOwners = {
  emailVerified: true,
  ownedLists: { some: publicLists },
} satisfies Prisma.UserWhereInput;

export const visibleOwners = (viewerId: string | null) => ({
  ...publicOwners,
  ...(viewerId && contactableBy(viewerId)),
});

// Lists whose owner has left can still have other admins.
export const visibleOwner = (viewerId: string): Prisma.WishlistWhereInput => ({
  OR: [{ ownerId: null }, { owner: contactableBy(viewerId) }],
});

export const visibleLists = (viewerId: string | null) => ({
  ...publicLists,
  ...(viewerId && visibleOwner(viewerId)),
});

export const availableWishes = {
  hidden: false,
  fulfilledAt: null,
  reservations: { none: { endedAt: null } },
} satisfies Prisma.WishWhereInput;
