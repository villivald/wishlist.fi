import { consumeRateLimit, lockUser } from "@/features/auth/service/security";
import {
  availableWishes,
  publicLists,
  visibleOwner,
  visibleOwners,
} from "@/features/discovery/service/access";
import {
  listMatches,
  literalSearch,
  personMatches,
  wishMatches,
  wishOrder,
} from "@/features/discovery/service/matches";
import { peopleOrderedByName } from "@/features/discovery/service/people-order";
import type { DiscoveryFilters } from "@/features/discovery/service/query";
import { imageSelection } from "@/features/media/types";
import { profileReference } from "@/features/moderation/profile-reference";
import { activePremiumGrantWhere } from "@/features/premium/service/entitlements";
import { readableWishes } from "@/features/wish/service/access";
import { wishPreviewSelection } from "@/features/wish/service/preview";
import { readableLists } from "@/features/wishlist/service/access";
import { lockWishlist } from "@/features/wishlist/service/lock";
import { readWishCounts } from "@/features/wishlist/service/wish-counts";
import { prisma } from "@/lib/prisma";
import { maxSearchPage, pageSize } from "@/utils/pagination";
import type { FavoriteKind } from "../types";
import { favoriteInput, parseFavoritesQuery } from "./schemas";

export class FavoriteError extends Error {}

const unavailable = "This item is unavailable or you no longer have access.";

export const setFavorite = async (
  userId: string,
  input: unknown,
  expected?: { listId?: string; profileRef?: string },
) => {
  const { kind, targetId, saved } = favoriteInput.parse(input);
  await consumeRateLimit("favorite-change", userId, 100, 10 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await lockUser(tx, userId);
    if (
      !(await tx.user.count({ where: { id: userId, emailVerified: true } }))
    ) {
      throw new FavoriteError("Verify your email to manage favorites.");
    }

    if (kind === "list") {
      const where = { userId, wishlistId: targetId };
      if (!saved) {
        await tx.favoriteList.deleteMany({ where });
        return;
      }
      await lockWishlist(tx, targetId);
      if (
        !(await tx.wishlist.count({
          where: { id: targetId, ...favoriteMatches(userId).lists.wishlist },
        }))
      ) {
        throw new FavoriteError(unavailable);
      }
      await tx.favoriteList.upsert({
        where: { userId_wishlistId: where },
        create: where,
        update: {},
      });
    } else if (kind === "wish") {
      const where = { userId, wishId: targetId };
      if (!saved) {
        await tx.favoriteWish.deleteMany({ where });
        return;
      }
      const parent = await tx.wish.findUnique({
        where: { id: targetId },
        select: { wishlistId: true },
      });
      if (
        !parent ||
        (expected?.listId && expected.listId !== parent.wishlistId)
      )
        throw new FavoriteError(unavailable);
      await lockWishlist(tx, parent.wishlistId);
      if (
        !(await tx.wish.count({
          where: {
            id: targetId,
            wishlistId: parent.wishlistId,
            ...favoriteMatches(userId).wishes.wish,
          },
        }))
      ) {
        throw new FavoriteError(unavailable);
      }
      await tx.favoriteWish.upsert({
        where: { userId_wishId: where },
        create: where,
        update: {},
      });
    } else {
      const person = await tx.user.findFirst({
        where: { username: targetId, ...(saved && visibleOwners(userId)) },
        select: { id: true },
      });
      if (!person && !saved) return;
      if (
        !person ||
        (expected?.profileRef &&
          profileReference(person.id, targetId) !== expected.profileRef)
      )
        throw new FavoriteError(unavailable);
      const where = { userId, personId: person.id };
      if (!saved) {
        await tx.favoritePerson.deleteMany({ where });
        return;
      }
      await tx.favoritePerson.upsert({
        where: { userId_personId: where },
        create: where,
        update: {},
      });
    }
  });
};

// Bounded to the visible page, with no per-card queries or other users' bookmarks.
export const readFavoriteIds = async (
  userId: string | null,
  kind: FavoriteKind,
  targetIds: string[],
): Promise<string[]> => {
  if (!userId || !targetIds.length) return [];
  const where = favoriteMatches(userId);
  if (kind === "list") {
    const rows = await prisma.favoriteList.findMany({
      where: { ...where.lists, wishlistId: { in: targetIds } },
      select: { wishlistId: true },
    });
    return rows.map(({ wishlistId }) => wishlistId);
  }
  if (kind === "wish") {
    const rows = await prisma.favoriteWish.findMany({
      where: { ...where.wishes, wishId: { in: targetIds } },
      select: { wishId: true },
    });
    return rows.map(({ wishId }) => wishId);
  }
  const rows = await prisma.favoritePerson.findMany({
    where: {
      ...where.people,
      person: { ...where.people.person, username: { in: targetIds } },
    },
    select: { person: { select: { username: true } } },
  });
  return rows.map(({ person }) => person.username);
};

// Combine search with the original visibility predicate. Both can have
// their own OR clauses, so spreading one over the other would lose access checks.
export function favoriteMatches(userId: string, f?: DiscoveryFilters) {
  const account = { userId, user: { emailVerified: true } };
  return {
    lists: {
      ...account,
      wishlist: {
        AND: [
          visibleOwner(userId),
          readableLists(userId),
          ...(f ? [listMatches(f)] : []),
        ],
      },
    },
    wishes: {
      ...account,
      wish: {
        AND: [
          { wishlist: visibleOwner(userId) },
          readableWishes(userId, true),
          ...(f ? [wishMatches(f)] : []),
          ...(f?.reservable
            ? [
                {
                  ...availableWishes,
                  wishlist: { publication: "PUBLISHED" as const },
                },
              ]
            : []),
        ],
      },
    },
    people: {
      ...account,
      person: { ...visibleOwners(userId), ...personMatches(f?.q ?? "") },
    },
  };
}

export const readFavorites = async (
  userId: string,
  query: { view?: string; page?: string } = {},
  filters?: DiscoveryFilters,
) => {
  const { view, page } = parseFavoritesQuery(query);
  const matches = favoriteMatches(userId, filters);
  const pagination = {
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    skip: (page - 1) * pageSize,
    take: pageSize + 1,
  };

  if (view === "lists") {
    const rows = await prisma.favoriteList.findMany({
      ...pagination,
      where: matches.lists,
      ...(filters?.sort === "title"
        ? {
            orderBy: [
              { wishlist: { title: "asc" as const } },
              { id: "asc" as const },
            ],
          }
        : {}),
      select: {
        wishlist: {
          select: {
            id: true,
            ownerId: true,
            owner: { select: { name: true, username: true } },
            title: true,
            theme: true,
            description: true,
            publication: true,
            visibility: true,
            image: imageSelection,
            wishes: wishPreviewSelection,
            reservationsEnabled: true,
            memberships: {
              where: { userId, role: "ADMIN" },
              select: { role: true },
              take: 1,
            },
          },
        },
      },
    });
    const counts = await readWishCounts(
      userId,
      rows.slice(0, pageSize).map(({ wishlist }) => wishlist.id),
    );
    return {
      view: "lists" as const,
      page,
      hasNextPage: rows.length > pageSize && page < maxSearchPage,
      lists: rows
        .slice(0, pageSize)
        .map(({ wishlist: { wishes, ownerId, memberships, ...list } }) => ({
          ...list,
          isOwner: ownerId === userId,
          canManage: memberships.length > 0,
          ...(counts.get(list.id) ?? {
            availableWishCount: 0,
            reservedWishCount: 0,
          }),
          previewImages: wishes.flatMap(({ image }) => (image ? [image] : [])),
        })),
    };
  }
  if (view === "wishes") {
    const rows = await prisma.favoriteWish.findMany({
      ...pagination,
      where: matches.wishes,
      ...(filters && filters.sort !== "newest"
        ? { orderBy: wishOrder[filters.sort].map((wish) => ({ wish })) }
        : {}),
      select: {
        wish: {
          select: {
            id: true,
            title: true,
            priceMinor: true,
            currency: true,
            priority: true,
            externalUrl: true,
            hidden: true,
            fulfilledAt: true,
            image: imageSelection,
            wishlist: {
              select: {
                id: true,
                title: true,
                ownerId: true,
                publication: true,
                reservationsEnabled: true,
                memberships: {
                  where: { userId, role: "ADMIN" },
                  select: { role: true },
                  take: 1,
                },
              },
            },
            reservations: {
              where: { endedAt: null },
              select: {
                userId: true,
                participants: {
                  where: { userId, status: "ACCEPTED" },
                  select: { id: true },
                },
              },
              take: 1,
            },
          },
        },
      },
    });
    return {
      view: "wishes" as const,
      page,
      hasNextPage: rows.length > pageSize && page < maxSearchPage,
      wishes: rows.slice(0, pageSize).map(
        ({
          wish: {
            reservations,
            wishlist: { ownerId, memberships, publication, ...wishlist },
            ...wish
          },
        }) => ({
          ...wish,
          wishlist: { ...wishlist, isOwner: ownerId === userId },
          canManage: memberships.length > 0,
          canReserve:
            wishlist.reservationsEnabled &&
            publication === "PUBLISHED" &&
            !wish.hidden &&
            !wish.fulfilledAt &&
            reservations.length === 0,
          isReserved: reservations.length > 0,
          isReservedByYou: reservations.some(
            (reservation) =>
              reservation.userId === userId ||
              reservation.participants.length > 0,
          ),
        }),
      ),
    };
  }
  const ordered =
    filters?.sort === "title"
      ? await peopleOrderedByName(literalSearch(filters.q), page, userId, true)
      : undefined;
  const rows = await prisma.favoritePerson.findMany({
    ...pagination,
    skip: ordered ? 0 : pagination.skip,
    where: {
      ...matches.people,
      ...(ordered ? { personId: { in: ordered.map((p) => p.id) } } : {}),
    },
    select: {
      person: {
        select: {
          id: true,
          username: true,
          showPremiumBadge: true,
          name: true,
          description: true,
          image: imageSelection,
          _count: {
            select: {
              ownedLists: { where: publicLists },
              premiumGrants: {
                where: activePremiumGrantWhere(),
              },
            },
          },
        },
      },
    },
  });
  if (ordered) {
    const positions = new Map(ordered.map(({ id }, index) => [id, index]));
    rows.sort(
      (a, b) => positions.get(a.person.id)! - positions.get(b.person.id)!,
    );
  }
  return {
    view: "people" as const,
    page,
    hasNextPage: rows.length > pageSize && page < maxSearchPage,
    people: rows
      .slice(0, pageSize)
      .map(({ person: { id, _count, ...person } }) => ({
        ...person,
        publicListCount: _count.ownedLists,
        showPremiumBadge: person.showPremiumBadge && _count.premiumGrants > 0,
        isViewer: id === userId,
        reportRef: profileReference(id, person.username),
      })),
  };
};

export const readFavoriteCounts = async (userId: string) => {
  const where = favoriteMatches(userId);
  const [lists, wishes, people] = await prisma.$transaction(
    [
      prisma.favoriteList.count({
        where: where.lists,
      }),
      prisma.favoriteWish.count({
        where: where.wishes,
      }),
      prisma.favoritePerson.count({
        where: where.people,
      }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  return { lists, wishes, people };
};
