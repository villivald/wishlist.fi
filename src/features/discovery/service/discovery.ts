import { imageSelection } from "@/features/media/types";
import { profileReference } from "@/features/moderation/profile-reference";
import { activePremiumGrantWhere } from "@/features/premium/service/entitlements";
import { wishPreviewSelection } from "@/features/wish/service/preview";
import { readWishCounts } from "@/features/wishlist/service/wish-counts";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { maxSearchPage, pageSize, readPageCount } from "@/utils/pagination";
import {
  availableWishes,
  publicLists,
  visibleLists,
  visibleOwners,
} from "./access";
import { curatedListSettings, readCuratedWishlistIds } from "./curated-lists";
import {
  listMatches,
  literalSearch,
  personMatches,
  wishMatches,
  wishOrder,
} from "./matches";
import { peopleOrderedByName } from "./people-order";
import { type DiscoveryQuery, parseDiscoveryQuery } from "./query";

const discoveryListSelection = {
  id: true,
  ownerId: true,
  owner: { select: { name: true, username: true } },
  title: true,
  theme: true,
  description: true,
  image: imageSelection,
  publication: true,
  visibility: true,
  reservationsEnabled: true,
  wishes: wishPreviewSelection,
} satisfies Prisma.WishlistSelect;

const publicCuratedLists = (viewerId: string | null) => ({
  ...visibleLists(viewerId),
  ...curatedListSettings,
});

export async function readHomepagePicks(viewerId: string | null = null) {
  const ids = readCuratedWishlistIds();
  if (!ids.length) return [];
  const lists = await prisma.wishlist.findMany({
    where: { ...publicCuratedLists(viewerId), id: { in: ids } },
    select: {
      id: true,
      title: true,
      description: true,
      image: imageSelection,
      wishes: wishPreviewSelection,
      publication: true,
      visibility: true,
      reservationsEnabled: true,
    },
  });
  const byId = new Map(lists.map((list) => [list.id, list]));
  return ids.flatMap((id) => byId.get(id) ?? []).slice(0, 3);
}

export const discoverLists = async (
  query: DiscoveryQuery,
  viewerId: string | null = null,
  includeOwners = false,
) => {
  const filters = parseDiscoveryQuery({ ...query, view: "lists" });
  if (filters.error) {
    return {
      filters,
      lists: [],
      curatedLists: [],
      hasNextPage: false,
      totalPages: 1,
    };
  }

  const defaultListView =
    !filters.owner &&
    !filters.reservable &&
    !filters.q &&
    filters.sort === "newest";
  const curatedIds = defaultListView ? readCuratedWishlistIds() : [];
  const where: Prisma.WishlistWhereInput = {
    ...visibleLists(viewerId),
    AND: listMatches(filters, includeOwners),
    ...(curatedIds.length
      ? {
          NOT: {
            id: { in: curatedIds },
            reservationsEnabled: curatedListSettings.reservationsEnabled,
          },
        }
      : {}),
  };
  const listQuery = prisma.wishlist.findMany({
    where,
    select: discoveryListSelection,
    orderBy:
      filters.sort === "title"
        ? [{ title: "asc" }, { id: "asc" }]
        : [{ createdAt: "desc" }, { id: "desc" }],
    skip: (filters.page - 1) * pageSize,
    take: pageSize + 1,
  });
  // Both reads must agree on eligibility while list settings are changing.
  const [lists, featured] =
    curatedIds.length && filters.page === 1
      ? await prisma.$transaction(
          [
            listQuery,
            prisma.wishlist.findMany({
              where: {
                ...publicCuratedLists(viewerId),
                id: { in: curatedIds },
              },
              select: discoveryListSelection,
            }),
          ],
          { isolationLevel: "RepeatableRead" },
        )
      : [await listQuery, []];

  const pageLists = lists.slice(0, pageSize);
  const featuredById = new Map(featured.map((list) => [list.id, list]));
  const [counts, totalPages] = await Promise.all([
    readWishCounts(
      viewerId,
      [...pageLists, ...featured].map(({ id }) => id),
    ),
    readPageCount(filters.page, lists.length, maxSearchPage, (take) =>
      prisma.wishlist.count({ where, take }),
    ),
  ]);
  const toCard = ({ ownerId, wishes, ...list }: (typeof lists)[number]) => ({
    ...list,
    isOwner: !!viewerId && ownerId === viewerId,
    previewImages: wishes.flatMap(({ image }) => (image ? [image] : [])),
    ...(counts.get(list.id) ?? {
      availableWishCount: 0,
      reservedWishCount: 0,
    }),
  });

  return {
    filters,
    lists: pageLists.map(toCard),
    curatedLists: curatedIds.flatMap((id) => {
      const list = featuredById.get(id);
      return list ? [toCard(list)] : [];
    }),
    hasNextPage: lists.length > pageSize && filters.page < maxSearchPage,
    totalPages,
  };
};

export const discoverWishes = async (
  query: DiscoveryQuery,
  viewerId: string | null = null,
  includeOwners = false,
) => {
  const filters = parseDiscoveryQuery({ ...query, view: "wishes" });
  const where: Prisma.WishWhereInput = {
    ...availableWishes,
    wishlist: visibleLists(viewerId),
    AND: wishMatches(filters, includeOwners),
  };
  const wishes = filters.error
    ? []
    : await prisma.wish.findMany({
        where,
        select: {
          id: true,
          title: true,
          description: true,
          externalUrl: true,
          image: imageSelection,
          priceMinor: true,
          currency: true,
          priority: true,
          wishlist: {
            select: {
              id: true,
              title: true,
              ownerId: true,
              reservationsEnabled: true,
            },
          },
        },
        orderBy: wishOrder[filters.sort],
        skip: (filters.page - 1) * pageSize,
        take: pageSize + 1,
      });

  return {
    filters,
    wishes: wishes
      .slice(0, pageSize)
      .map(({ wishlist: { ownerId, ...wishlist }, ...wish }) => ({
        ...wish,
        wishlist: { ...wishlist, isOwner: !!viewerId && ownerId === viewerId },
      })),
    hasNextPage:
      !filters.error &&
      wishes.length > pageSize &&
      filters.page < maxSearchPage,
    totalPages: filters.error
      ? 1
      : await readPageCount(
          filters.page,
          wishes.length,
          maxSearchPage,
          (take) => prisma.wish.count({ where, take }),
        ),
  };
};

export const discoverUsers = async (
  query: DiscoveryQuery,
  viewerId: string | null = null,
) => {
  const filters = parseDiscoveryQuery({ ...query, view: "users" });
  const orderedPeople =
    !filters.error && filters.sort === "title"
      ? await peopleOrderedByName(
          literalSearch(filters.q),
          filters.page,
          viewerId,
        )
      : null;
  const where = { ...visibleOwners(viewerId), ...personMatches(filters.q) };
  const users = filters.error
    ? []
    : await prisma.user.findMany({
        where: {
          ...where,
          ...(orderedPeople
            ? { id: { in: orderedPeople.map(({ id }) => id) } }
            : {}),
        },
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
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: orderedPeople ? 0 : (filters.page - 1) * pageSize,
        take: pageSize + 1,
      });

  const positions = new Map(orderedPeople?.map(({ id }, index) => [id, index]));
  const sortedUsers = orderedPeople
    ? users.toSorted(
        (first, second) => positions.get(first.id)! - positions.get(second.id)!,
      )
    : users;

  return {
    filters,
    users: sortedUsers.slice(0, pageSize).map(({ id, _count, ...user }) => ({
      ...user,
      isViewer: id === viewerId,
      reportRef: viewerId ? profileReference(id, user.username) : undefined,
      publicListCount: _count.ownedLists,
      showPremiumBadge: user.showPremiumBadge && _count.premiumGrants > 0,
    })),
    hasNextPage:
      !filters.error && users.length > pageSize && filters.page < maxSearchPage,
    totalPages: filters.error
      ? 1
      : await readPageCount(filters.page, users.length, maxSearchPage, (take) =>
          prisma.user.count({ where, take }),
        ),
  };
};
