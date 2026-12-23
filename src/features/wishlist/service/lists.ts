import { lockUser } from "@/features/auth/service/security";
import { imageSelection } from "@/features/media/types";
import {
  checkImages,
  checkPosting,
  checkPublication,
  checkPublicProfile,
  imageFields,
} from "@/features/moderation/service/posting";
import { requirePremium } from "@/features/premium/service/entitlements";
import { wishPreviewSelection } from "@/features/wish/service/preview";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { maxPage, pageSize, readPageCount } from "@/utils/pagination";
import { type ListAccess, listAccess } from "../list-access";
import {
  canInteractWithOwner,
  manageableLists,
  ownerContact,
  readableLists,
} from "./access";
import { WishlistError } from "./errors";
import { lockWishlist } from "./lock";
import { endListReservations } from "./reservation-review";
import {
  createWishlistSchema,
  publicationSchema,
  wishlistIdSchema,
  wishlistSchema,
} from "./schemas";
import { readWishCounts } from "./wish-counts";

export {
  ReservationReviewRequired,
  type ReservedWish,
  WishlistError,
} from "./errors";

const listFields = {
  image: imageSelection,
  id: true,
  title: true,
  theme: true,
  description: true,
  publication: true,
  visibility: true,
  reservationsEnabled: true,
} satisfies Prisma.WishlistSelect;

export const readWishlist = async (id: string, userId: string | null) =>
  (await readWishlistWithMembership(id, userId))?.details ?? null;

export const readWishlistWithMembership = async (
  id: string,
  userId: string | null,
) => {
  if (!wishlistIdSchema.safeParse(id).success) {
    return null;
  }

  const list = await prisma.wishlist.findFirst({
    where: { id, ...readableLists(userId) },
    select: {
      ...listFields,
      ownerId: true,
      owner: { select: { username: true, ...ownerContact(userId) } },
      memberships: {
        where: {
          userId: userId ?? "",
          user: { emailVerified: true },
        },
        select: { id: true, role: true },
      },
    },
  });

  if (!list) {
    return null;
  }

  const { memberships, ownerId, owner, ...details } = list;
  const canManage = memberships[0]?.role === "ADMIN";

  return {
    membershipId: userId && ownerId !== userId ? memberships[0]?.id : undefined,
    details: {
      ...details,
      owner: owner && { username: owner.username },
      canInteract: canInteractWithOwner(owner),
      canManage,
      ...(canManage ? { ownerId } : {}),
    },
  };
};

export const readManagedWishlist = (
  id: string,
  userId: string,
  db: Prisma.TransactionClient = prisma,
) => {
  if (!wishlistIdSchema.safeParse(id).success) {
    return Promise.resolve(null);
  }

  return db.wishlist.findFirst({
    where: { id, ...manageableLists(userId) },
    select: { ...listFields, ownerId: true },
  });
};

export const readMyWishlists = async (
  userId: string,
  page = 1,
  includeShared = false,
) => {
  const currentPage =
    Number.isSafeInteger(page) && page > 0 ? Math.min(page, maxPage) : 1;
  const where = {
    archivedAt: null,
    ...(includeShared ? {} : { ownerId: userId }),
    memberships: {
      some: {
        userId,
        user: { emailVerified: true },
        ...(includeShared ? {} : { role: "ADMIN" }),
      },
    },
  } satisfies Prisma.WishlistWhereInput;
  const results = await prisma.wishlist.findMany({
    where,
    select: {
      ...listFields,
      ownerId: true,
      owner: { select: { username: true, ...ownerContact(userId) } },
      wishes: wishPreviewSelection,
      memberships: { where: { userId }, select: { id: true, role: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (currentPage - 1) * pageSize,
    take: pageSize + 1,
  });
  const lists = results.slice(0, pageSize);
  const [counts, totalPages] = await Promise.all([
    readWishCounts(
      userId,
      lists.map(({ id }) => id),
    ),
    readPageCount(currentPage, results.length, maxPage, (take) =>
      prisma.wishlist.count({ where, take }),
    ),
  ]);

  return {
    lists: lists.map(({ wishes, memberships, ownerId, ...list }) => {
      const membership = memberships[0];
      const canManage = membership?.role === "ADMIN";
      const accessible = canManage || list.publication === "PUBLISHED";
      return {
        ...list,
        title: accessible ? list.title : null,
        image: accessible ? list.image : null,
        description: accessible ? list.description : null,
        owner:
          accessible && list.owner ? { username: list.owner.username } : null,
        canInteract: accessible && canInteractWithOwner(list.owner),
        theme: accessible ? list.theme : "classic",
        isOwner: ownerId === userId,
        canManage,
        membership,
        ...(counts.get(list.id) ?? {
          availableWishCount: 0,
          reservedWishCount: 0,
        }),
        previewImages: accessible
          ? wishes.flatMap(({ image }) => (image ? [image] : []))
          : [],
      };
    }),
    totalPages,
    hasNextPage: results.length > pageSize && currentPage < maxPage,
    page: currentPage,
  };
};

export const createWishlist = async (userId: string, input: unknown) => {
  const data = createWishlistSchema.parse(input);
  return prisma.$transaction((tx) =>
    createWishlistInTransaction(tx, userId, data),
  );
};

export async function createWishlistInTransaction(
  tx: Prisma.TransactionClient,
  userId: string,
  {
    visibility,
    publication,
    ...data
  }: ReturnType<typeof createWishlistSchema.parse>,
) {
  await lockUser(tx, userId);
  const user = await tx.user.findFirst({
    where: { id: userId, emailVerified: true },
    select: { id: true },
  });

  if (!user) {
    throw new WishlistError(
      "Sign in with a verified account to create a list.",
    );
  }

  if (visibility === "PRIVATE" || (data.theme && data.theme !== "classic"))
    await requirePremium(user.id, tx);

  await checkPosting(tx, userId, data);
  if (visibility === "PUBLIC" && publication === "PUBLISHED")
    await checkPublicProfile(tx, userId);
  return tx.wishlist.create({
    data: {
      ...data,
      description: data.description || null,
      ownerId: user.id,
      titleAuthorId: user.id,
      descriptionAuthorId: data.description ? user.id : null,
      publication,
      visibility,
      memberships: { create: { userId: user.id, role: "ADMIN" } },
    },
    select: { id: true },
  });
}
export const lockManagedWishlist = async (
  tx: Prisma.TransactionClient,
  id: string,
  userId: string,
) => {
  await lockUser(tx, userId);
  await lockWishlist(tx, id);

  const list = await tx.wishlist.findFirst({
    where: { id, ...manageableLists(userId) },
    select: { publication: true, visibility: true },
  });

  if (!list) {
    throw new WishlistError(
      "This list is unavailable or you do not have permission to change it.",
    );
  }
  return list;
};

export const updateWishlist = async (
  userId: string,
  id: string,
  input: unknown,
) => {
  await prisma.$transaction((tx) =>
    updateWishlistInTransaction(tx, userId, id, input),
  );
};

export async function updateWishlistInTransaction(
  tx: Prisma.TransactionClient,
  userId: string,
  id: string,
  input: unknown,
) {
  const data = wishlistSchema.parse(input);
  await lockManagedWishlist(tx, id, userId);
  await checkPosting(tx, userId, data);
  const current = await tx.wishlist.findUniqueOrThrow({
    where: { id },
    select: {
      title: true,
      description: true,
      theme: true,
      ownerId: true,
      image: { select: imageFields },
    },
  });
  if (current.image) await checkImages(tx, [current.image]);
  if (data.theme && data.theme !== current.theme && data.theme !== "classic") {
    await requirePremium(current.ownerId!, tx);
  }
  await tx.wishlist.update({
    where: { id },
    data: {
      ...data,
      description: data.description || null,
      ...(data.title !== current.title && { titleAuthorId: userId }),
      ...((data.description || null) !== current.description && {
        descriptionAuthorId: data.description ? userId : null,
      }),
    },
  });
}

export const setWishlistPublication = async (
  userId: string,
  id: string,
  value: unknown,
  confirmedReservationIds: readonly string[] = [],
  expectedAccess?: ListAccess,
) => {
  const publication = publicationSchema.parse(value);

  return prisma.$transaction(async (tx) => {
    const list = await lockManagedWishlist(tx, id, userId);
    if (expectedAccess && listAccess(list) !== expectedAccess)
      throw new WishlistError(
        "List access changed. Refresh this page and review it before continuing.",
      );

    if (publication === "PUBLISHED")
      await checkPublication(tx, userId, id, list.visibility);
    let endedReservations = 0;
    if (publication === "DRAFT") {
      // The same lock serializes new reservations, so a newly reserved wish
      // cannot slip through between review and the destructive update.
      endedReservations = await endListReservations(
        tx,
        id,
        confirmedReservationIds,
      );
    }

    await tx.wishlist.update({ where: { id }, data: { publication } });
    return { endedReservations };
  });
};

export const deleteWishlist = async (userId: string, id: string) => {
  await prisma.$transaction((tx) =>
    deleteWishlistInTransaction(tx, userId, id),
  );
};

export async function deleteWishlistInTransaction(
  tx: Prisma.TransactionClient,
  userId: string,
  id: string,
) {
  await lockManagedWishlist(tx, id, userId);
  // Wishes, memberships, and reservations cascade with their deleted list.
  await tx.wishlist.delete({ where: { id } });
}
