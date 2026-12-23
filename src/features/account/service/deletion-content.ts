import type { Prisma } from "@/generated/prisma/client";

const affectedWishes = (userId: string): Prisma.WishWhereInput => ({
  OR: [
    { authorId: userId },
    { titleAuthorId: userId },
    { descriptionAuthorId: userId },
    { urlAuthorId: userId },
    { image: { uploaderId: userId } },
  ],
});

// Includes contributions on lists the person no longer has permission to open.
export const affectedContent = (userId: string): Prisma.WishlistWhereInput => ({
  OR: [
    { ownerId: userId },
    { titleAuthorId: userId },
    { descriptionAuthorId: userId },
    { image: { uploaderId: userId } },
    { guestLinks: { some: { labelAuthorId: userId } } },
    { wishes: { some: affectedWishes(userId) } },
  ],
});

export async function planContentDeletion(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const image = { select: { id: true, uploaderId: true } };
  const lists = await tx.wishlist.findMany({
    where: affectedContent(userId),
    orderBy: { id: "asc" },
    select: {
      id: true,
      title: true,
      updatedAt: true,
      archivedAt: true,
      ownerId: true,
      titleAuthorId: true,
      descriptionAuthorId: true,
      image,
      owner: { select: { locale: true } },
      memberships: {
        where: {
          userId: { not: userId },
          role: "ADMIN",
          user: { emailVerified: true },
        },
        orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
        take: 1,
        select: {
          userId: true,
          user: { select: { username: true, locale: true } },
        },
      },
      guestLinks: {
        where: { labelAuthorId: userId },
        orderBy: { id: "asc" },
        select: { id: true },
      },
      wishes: {
        where: {
          OR: [affectedWishes(userId), { wishlist: { ownerId: userId } }],
        },
        orderBy: { id: "asc" },
        select: {
          id: true,
          updatedAt: true,
          authorId: true,
          titleAuthorId: true,
          descriptionAuthorId: true,
          urlAuthorId: true,
          image,
        },
      },
    },
  });
  const wishIds: string[] = [];
  const imageIds: string[] = [];
  const otherContributor = (id: string | null) => id !== null && id !== userId;
  const plans = lists.map((list) => {
    const owned = list.ownerId === userId;
    const successor =
      owned && !list.archivedAt ? (list.memberships[0] ?? null) : null;
    // A missing wish author can be a previous collaborator. Never assume it was the owner.
    const shared =
      list.wishes.some((wish) => wish.authorId !== userId) ||
      otherContributor(list.titleAuthorId) ||
      otherContributor(list.descriptionAuthorId) ||
      otherContributor(list.image?.uploaderId ?? null);
    const action = !owned
      ? "keep"
      : successor
        ? "transfer"
        : shared
          ? "archive"
          : "delete";
    const locale = successor?.user.locale ?? list.owner?.locale;
    const edits = [];
    for (const wish of list.wishes) {
      const remove = wish.authorId === userId;
      if (wish.image && (remove || wish.image.uploaderId === userId))
        imageIds.push(wish.image.id);
      if (remove) {
        wishIds.push(wish.id);
        continue;
      }
      const data = {
        ...(wish.titleAuthorId === userId && {
          title: locale === "fi" ? "Toive" : "Wish",
        }),
        ...(wish.descriptionAuthorId === userId && { description: null }),
        ...(wish.urlAuthorId === userId && { externalUrl: null }),
      };
      if (Object.keys(data).length) edits.push({ id: wish.id, data });
    }
    if (list.image && (action === "delete" || list.image.uploaderId === userId))
      imageIds.push(list.image.id);
    // For pre-migration lists, clear unattributed owner-facing text on handoff.
    const clears = (id: string | null) =>
      id === userId || (owned && id === null);
    return {
      id: list.id,
      title: list.title,
      active: owned && !list.archivedAt,
      action,
      successor,
      edits,
      guestIds: list.guestLinks.map(({ id }) => id),
      guestLabel: locale === "fi" ? "Vieraslinkki" : "Guest link",
      fields: {
        ...(clears(list.titleAuthorId) && { title: "Wishlist" }),
        ...(clears(list.descriptionAuthorId) && { description: null }),
      },
    } as const;
  });
  return { plans, wishIds, imageIds, lists };
}

export async function eraseContent(
  tx: Prisma.TransactionClient,
  userId: string,
  content: Awaited<ReturnType<typeof planContentDeletion>>,
) {
  // Detach before cascades so the existing cleanup worker can remove every variant.
  await tx.media.updateMany({
    where: { OR: [{ userId }, { id: { in: content.imageIds } }] },
    data: {
      userId: null,
      wishlistId: null,
      wishId: null,
      cleanupAfter: new Date(),
    },
  });
  // This also removes reservations, group participants and favorites on these wishes.
  await tx.wish.deleteMany({
    where: { id: { in: content.wishIds }, authorId: userId },
  });
  for (const {
    id,
    action,
    successor,
    fields,
    edits,
    guestIds,
    guestLabel,
    active,
  } of content.plans) {
    if (action === "delete") {
      await tx.wishlist.delete({ where: { id } });
      continue;
    }
    const data = {
      ...fields,
      ...(successor && { ownerId: successor.userId }),
      ...(action === "archive" && {
        ownerId: null,
        ...(active && { archivedAt: new Date() }),
      }),
    };
    if (Object.keys(data).length)
      await tx.wishlist.update({ where: { id }, data });
    if (fields.title)
      await tx.invitation.updateMany({
        where: { wishlistId: id },
        data: { emailListTitle: null },
      });
    if (guestIds.length)
      await tx.guestLink.updateMany({
        where: { id: { in: guestIds } },
        data: { label: guestLabel },
      });
    for (const edit of edits)
      await tx.wish.update({ where: { id: edit.id }, data: edit.data });
  }
}
