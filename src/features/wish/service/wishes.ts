import {
  attachStagedImage,
  detachImage,
  stageImage,
} from "@/features/media/service/media";
import { imageSelection } from "@/features/media/types";
import {
  checkExistingWish,
  checkImages,
  checkPost,
  checkPosting,
  imageFields,
} from "@/features/moderation/service/posting";
import { participantReservation } from "@/features/reservation/service/access";
import {
  canInteractWithOwner,
  manageableLists,
  ownerContact,
  readableLists,
} from "@/features/wishlist/service/access";
import { lockManagedWishlist } from "@/features/wishlist/service/lists";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { maxPage, pageSize, readPageCount } from "@/utils/pagination";
import { readableWishes } from "./access";
import {
  wishSchema,
  wishSortSchema,
  wishTransitionSchema,
  wishViewSchema,
} from "./schemas";

export class WishError extends Error {}

// Run an optional review against locked rows before applying a client edit.
export type WishReview = (tx: Prisma.TransactionClient) => Promise<void>;

const wishFields = {
  image: imageSelection,
  id: true,
  title: true,
  description: true,
  externalUrl: true,
  priceMinor: true,
  currency: true,
  priority: true,
  hidden: true,
  fulfilledAt: true,
} satisfies Prisma.WishSelect;

const reservationStatus = {
  _count: { select: { reservations: { where: { endedAt: null } } } },
} satisfies Prisma.WishSelect;

const orderings = {
  newest: [{ createdAt: "desc" }, { id: "desc" }],
  oldest: [{ createdAt: "asc" }, { id: "asc" }],
  priority: [
    { priority: { sort: "desc", nulls: "last" } },
    { createdAt: "desc" },
    { id: "desc" },
  ],
  title: [{ title: "asc" }, { id: "asc" }],
} satisfies Record<string, Prisma.WishOrderByWithRelationInput[]>;

export const readListWishes = async (
  listId: string,
  userId: string | null,
  options: {
    sort?: string;
    view?: string;
    page?: number;
    reserved?: boolean;
  } = {},
) => {
  const sort = wishSortSchema.parse(options.sort);
  const view = wishViewSchema.parse(options.view);
  const requestedPage = options.page ?? 1;
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? Math.min(requestedPage, maxPage)
      : 1;

  const where = {
    wishlistId: listId,
    ...readableWishes(userId, true),
    wishlist: readableLists(userId),
    ...(options.reserved ? { reservations: { some: { endedAt: null } } } : {}),
    fulfilledAt: view === "fulfilled" ? { not: null } : null,
  } satisfies Prisma.WishWhereInput;
  const results = await prisma.wish.findMany({
    where,
    select: {
      ...wishFields,
      ...reservationStatus,
      reservations: {
        where: participantReservation(userId ?? ""),
        select: { id: true },
        take: 1,
      },
    },
    orderBy: orderings[sort],
    skip: (page - 1) * pageSize,
    take: pageSize + 1,
  });

  return {
    wishes: results
      .slice(0, pageSize)
      .map(({ _count, reservations, ...wish }) => ({
        ...wish,
        isReserved: _count.reservations > 0,
        isReservedByYou: reservations.length > 0,
      })),
    totalPages: await readPageCount(page, results.length, maxPage, (take) =>
      prisma.wish.count({ where, take }),
    ),
    hasNextPage: results.length > pageSize && page < maxPage,
    page,
    sort,
    view,
  };
};

const detailFields = (userId: string | null) =>
  ({
    ...wishFields,
    _count: {
      select: {
        reservations: { where: participantReservation(userId ?? "") },
      },
    },
    wishlist: {
      select: {
        id: true,
        title: true,
        publication: true,
        reservationsEnabled: true,
        owner: { select: ownerContact(userId) },
        memberships: {
          where: {
            userId: userId ?? "",
            user: { emailVerified: true },
          },
          select: { role: true },
        },
      },
    },
    reservations: {
      where: { endedAt: null },
      select: { id: true, groupEnabled: true },
    },
  }) satisfies Prisma.WishSelect;

function describeWish(
  wish: Prisma.WishGetPayload<{ select: ReturnType<typeof detailFields> }>,
) {
  const {
    wishlist: {
      memberships,
      publication,
      reservationsEnabled,
      owner,
      ...wishlist
    },
    reservations,
    _count,
    ...details
  } = wish;

  const canManage = memberships.some(({ role }) => role === "ADMIN");
  const canInteract = canInteractWithOwner(owner);
  const isReservedByYou = _count.reservations > 0;

  return {
    ...details,
    wishlist,
    canManage,
    isReserved: reservations.length > 0,
    isReservedByYou,
    canStartGroup:
      isReservedByYou && reservationsEnabled && publication === "PUBLISHED",
    isGroupReservation: isReservedByYou && !!reservations[0]?.groupEnabled,
    reservationId:
      canManage || isReservedByYou ? (reservations[0]?.id ?? null) : null,
    canOpenList: canInteract || memberships.length > 0,
    canShare: canInteract && publication === "PUBLISHED" && !details.hidden,
    canInteract,
    canReserve:
      canInteract &&
      publication === "PUBLISHED" &&
      reservationsEnabled &&
      !details.hidden &&
      !details.fulfilledAt &&
      reservations.length === 0,
  };
}

// Project the same per-viewer reservation details as readWish in one page query.
export const readCurrentWishes = async (
  listId: string,
  userId: string | null,
  page: number,
  options: {
    sort?: keyof typeof orderings;
    fulfilled?: boolean;
    reserved?: boolean;
  } = {},
) => {
  const where = {
    wishlistId: listId,
    ...readableWishes(userId, true),
    wishlist: readableLists(userId),
    fulfilledAt: options.fulfilled ? { not: null } : null,
    ...(options.reserved && { reservations: { some: { endedAt: null } } }),
  } satisfies Prisma.WishWhereInput;
  const results = await prisma.wish.findMany({
    where,
    select: detailFields(userId),
    orderBy: orderings[options.sort ?? "newest"],
    skip: (page - 1) * pageSize,
    take: pageSize + 1,
  });
  return {
    wishes: results.slice(0, pageSize).map(describeWish),
    totalPages: await readPageCount(page, results.length, maxPage, (take) =>
      prisma.wish.count({ where, take }),
    ),
    hasNextPage: results.length > pageSize && page < maxPage,
    page,
  };
};

export const readWish = async (
  listId: string,
  wishId: string,
  userId: string | null,
  manage = false,
) => {
  if (
    ![listId, wishId].every((id) => wishlistIdSchema.safeParse(id).success) ||
    (manage && !userId)
  ) {
    return null;
  }

  const wish = await prisma.wish.findFirst({
    where: {
      id: wishId,
      wishlistId: listId,
      ...(manage && userId
        ? { wishlist: manageableLists(userId) }
        : readableWishes(userId, true)),
    },
    select: detailFields(userId),
  });
  return wish ? describeWish(wish) : null;
};

export const createWish = async (
  userId: string,
  listId: string,
  input: unknown,
  image?: { bytes: Buffer; alt: string },
) => {
  const data = wishSchema.parse(input);
  if (image) checkPost(data);
  const imageId = image
    ? await stageImage(
        userId,
        { kind: "list", listId },
        image.alt.trim() || data.title,
        image.bytes,
      )
    : null;

  return prisma.$transaction((tx) =>
    createWishInTransaction(tx, userId, listId, data, imageId),
  );
};

export async function createWishInTransaction(
  tx: Prisma.TransactionClient,
  userId: string,
  listId: string,
  data: ReturnType<typeof wishSchema.parse>,
  imageId: string | null,
) {
  await lockManagedWishlist(tx, listId, userId);

  await checkPosting(tx, userId, data);
  const wish = await tx.wish.create({
    data: {
      ...data,
      wishlistId: listId,
      authorId: userId,
      titleAuthorId: userId,
      descriptionAuthorId: data.description ? userId : null,
      urlAuthorId: data.externalUrl ? userId : null,
    },
    select: { id: true },
  });
  if (imageId) {
    await attachStagedImage(
      tx,
      userId,
      { kind: "wish", listId, wishId: wish.id },
      imageId,
    );
  }
  return wish;
}

const lockManagedWish = async (
  tx: Prisma.TransactionClient,
  userId: string,
  listId: string,
  wishId: string,
) => {
  wishlistIdSchema.parse(wishId);
  await lockManagedWishlist(tx, listId, userId);

  const wish = await tx.wish.findFirst({
    where: { id: wishId, wishlistId: listId },
    select: {
      id: true,
      title: true,
      description: true,
      externalUrl: true,
      fulfilledAt: true,
      image: { select: imageFields },
    },
  });

  if (!wish) {
    throw new WishError(
      "This wish is unavailable or you do not have permission to change it.",
    );
  }

  return wish;
};

export const updateWish = async (
  userId: string,
  listId: string,
  wishId: string,
  input: unknown,
  image?: { bytes: Buffer; alt: string } | null,
  review?: WishReview,
) => {
  const data = wishSchema.parse(input);
  if (image) checkPost(data);
  const target = { kind: "wish" as const, listId, wishId };
  const imageId = image
    ? await stageImage(
        userId,
        target,
        image.alt.trim() || data.title,
        image.bytes,
      )
    : null;

  await prisma.$transaction(async (tx) => {
    const current = await lockManagedWish(tx, userId, listId, wishId);
    await review?.(tx);
    await checkPosting(tx, userId, data);
    if (image === undefined && current.image)
      await checkImages(tx, [current.image]);

    if (data.hidden) {
      await tx.reservation.updateMany({
        where: { wishId, endedAt: null },
        data: { endedAt: new Date() },
      });
    }

    await tx.wish.update({
      where: { id: wishId },
      data: {
        ...data,
        ...(current.title !== data.title && { titleAuthorId: userId }),
        ...(current.description !== data.description && {
          descriptionAuthorId: data.description ? userId : null,
        }),
        ...(current.externalUrl !== data.externalUrl && {
          urlAuthorId: data.externalUrl ? userId : null,
        }),
      },
    });
    if (imageId) await attachStagedImage(tx, userId, target, imageId);
    else if (image === null) await detachImage(tx, userId, target);
  });
};

export const transitionWish = async (
  userId: string,
  listId: string,
  wishId: string,
  value: unknown,
  review?: WishReview,
) => {
  const transition = wishTransitionSchema.parse(value);

  await prisma.$transaction(async (tx) => {
    const wish = await lockManagedWish(tx, userId, listId, wishId);
    await review?.(tx);

    if (transition === "unhide" || transition === "reopen")
      await checkExistingWish(tx, userId, wishId);
    if (transition === "hide" || transition === "fulfill") {
      await tx.reservation.updateMany({
        where: { wishId, endedAt: null },
        data: { endedAt: new Date() },
      });
    }

    const data =
      transition === "hide" || transition === "unhide"
        ? { hidden: transition === "hide" }
        : {
            fulfilledAt:
              transition === "fulfill"
                ? (wish.fulfilledAt ?? new Date())
                : null,
          };

    await tx.wish.update({ where: { id: wishId }, data });
  });
};

export const deleteWish = async (
  userId: string,
  listId: string,
  wishId: string,
  review?: WishReview,
) => {
  await prisma.$transaction(async (tx) => {
    await lockManagedWish(tx, userId, listId, wishId);
    await review?.(tx);
    await tx.wish.delete({ where: { id: wishId } });
  });
};
