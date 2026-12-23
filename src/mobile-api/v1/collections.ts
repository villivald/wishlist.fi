import { z } from "zod";
import { usernameSchema } from "@/features/auth/service/schemas";
import {
  availableWishes,
  publicLists,
  publicOwners,
  visibleLists,
  visibleOwners,
} from "@/features/discovery/service/access";
import { getCuratedWishlistCopy } from "@/features/discovery/service/curated-lists";
import {
  discoverLists,
  discoverUsers,
  discoverWishes,
  readHomepagePicks,
} from "@/features/discovery/service/discovery";
import {
  listMatches,
  literalSearch,
  personMatches,
  wishMatches,
} from "@/features/discovery/service/matches";
import {
  favoriteMatches,
  readFavoriteCounts,
  readFavoriteIds,
  readFavorites,
} from "@/features/favorites/service/favorites";
import { parseFavoritesQuery } from "@/features/favorites/service/schemas";
import { imageSelection } from "@/features/media/types";
import { profileReference } from "@/features/moderation/profile-reference";
import { activePremiumGrantWhere } from "@/features/premium/service/entitlements";
import { listAccess } from "@/features/wishlist/list-access";
import { readableLists } from "@/features/wishlist/service/access";
import type { Prisma } from "@/generated/prisma/client";
import { type Locale, locales } from "@/i18n/config";
import { prisma } from "@/lib/prisma";
import { maxSearchPage, readPageCount } from "@/utils/pagination";
import {
  collectionFilters,
  type CollectionQuery,
  collectionQuery as query,
} from "./collection-query";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  includesFavorites,
  includesProfileSettings,
  includesWishCounts,
  json,
  viewer,
} from "./http";
import { image, portrait, summary } from "./reads";
import { category, collectionPage, homePicks, publicProfile } from "./records";
import { ownerOptions, resultCount } from "./records";

type List = Awaited<ReturnType<typeof discoverLists>>["lists"][number];
type Person = Awaited<ReturnType<typeof discoverUsers>>["users"][number];
function listCard(
  list: List,
  totals: boolean,
  lang?: Locale,
  featured = false,
) {
  const copy = lang && getCuratedWishlistCopy(list, lang);
  return {
    id: list.id,
    title: copy?.title ?? list.title,
    theme: list.theme,
    access: listAccess(list),
    ownerUsername: list.owner?.username ?? null,
    image: image(
      lang ? list.image : (list.image ?? list.previewImages[0] ?? null),
    ),
    ...(lang && {
      previewImages: list.image ? [] : list.previewImages.map(image),
    }),
    reservationsEnabled: list.reservationsEnabled,
    availableWishCount: list.availableWishCount,
    ...(totals && { reservedWishCount: list.reservedWishCount }),
    featured,
  };
}
function personCard(person: Person, badges: boolean, lang?: Locale) {
  return {
    username: person.username,
    name: person.name,
    image: portrait(person.image, !!lang),
    publicListCount: person.publicListCount,
    ...(badges && { premiumBadge: person.showPremiumBadge }),
  };
}

// A page needs at most one lookup for its bylines. Check list access
// again, and never identify a wish by the person who reserved it.
async function withOwners<T extends { listId: string }>(
  items: T[],
  userId: string | null,
) {
  if (!items.length) return [];
  const lists = await prisma.wishlist.findMany({
    where: {
      ...readableLists(userId),
      id: { in: [...new Set(items.map((item) => item.listId))] },
    },
    select: { id: true, owner: { select: { username: true } } },
  });
  const owners = new Map(
    lists.map((list) => [list.id, list.owner?.username ?? null]),
  );
  return items
    .filter((item) => owners.has(item.listId))
    .map((item) => ({ ...item, ownerUsername: owners.get(item.listId) }));
}

async function browse(
  input: CollectionQuery,
  id: string | null,
  badges: boolean,
  totals: boolean,
) {
  const { view, page, lang } = input;
  const params = {
    ...input,
    q: collectionFilters(input).q,
    page: String(page),
  };
  if (view === "people") {
    const { users, hasNextPage, totalPages } = await discoverUsers(params, id);
    return {
      view,
      hasNextPage,
      ...(input.mode === "pages" && { totalPages }),
      items: users.map((person) => personCard(person, badges, lang)),
    };
  }
  if (view === "wishes") {
    const { wishes, hasNextPage, totalPages } = await discoverWishes(
      params,
      id,
      true,
    );
    return {
      view,
      hasNextPage,
      ...(input.mode === "pages" && { totalPages }),
      items: await withOwners(
        wishes.map((wish) => ({
          ...summary(wish),
          listId: wish.wishlist.id,
          status: wish.wishlist.reservationsEnabled ? "available" : "disabled",
        })),
        id,
      ),
    };
  }
  const { curatedLists, lists, hasNextPage, totalPages } = await discoverLists(
    params,
    id,
    true,
  );
  return {
    view: "lists",
    hasNextPage,
    ...(input.mode === "pages" && { totalPages }),
    items: [
      ...curatedLists.map((list) => listCard(list, totals, lang, true)),
      ...lists.map((list) => listCard(list, totals, lang)),
    ],
  };
}

async function favorites(
  input: CollectionQuery,
  id: string,
  badges: boolean,
  totals: boolean,
) {
  const { view, page, lang } = input;
  const counts = await readFavoriteCounts(id);
  const selected = category.parse(parseFavoritesQuery({ view }, counts).view);
  const result = await readFavorites(
    id,
    {
      view: selected,
      page: String(page),
    },
    collectionFilters({ ...input, view: selected }),
  );
  const size =
    result.view === "lists"
      ? result.lists.length
      : result.view === "people"
        ? result.people.length
        : result.wishes.length;
  const totalPages =
    input.mode === "pages"
      ? await readPageCount(
          page,
          size + Number(result.hasNextPage),
          maxSearchPage,
          (take) => favoriteCount({ ...input, view: selected }, id, take),
        )
      : undefined;
  const fields = {
    counts,
    view: result.view,
    hasNextPage: result.hasNextPage,
    ...(totalPages && { totalPages }),
  };
  switch (result.view) {
    case "lists":
      return {
        ...fields,
        items: result.lists.map((list) => listCard(list, totals, lang)),
      };
    case "people":
      return {
        ...fields,
        items: result.people.map((person) => personCard(person, badges, lang)),
      };
    case "wishes":
      return {
        ...fields,
        items: await withOwners(
          result.wishes.map((wish) => ({
            ...summary(wish),
            listId: wish.wishlist.id,
            status: wish.isReservedByYou
              ? "mine"
              : wish.isReserved
                ? "reserved"
                : wish.canReserve
                  ? "available"
                  : "disabled",
          })),
          id,
        ),
      };
  }
}

async function verifiedReader(request: Request) {
  const { user } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  return user.id;
}

function favoriteCount(input: CollectionQuery, id: string, take?: number) {
  const where = favoriteMatches(id, collectionFilters(input));
  if (input.view === "wishes")
    return prisma.favoriteWish.count({ where: where.wishes, take });
  if (input.view === "people")
    return prisma.favoritePerson.count({ where: where.people, take });
  return prisma.favoriteList.count({ where: where.lists, take });
}

function browseCount(input: CollectionQuery, id: string | null) {
  const f = collectionFilters(input);
  if (input.view === "people")
    return prisma.user.count({
      where: { ...visibleOwners(id), ...personMatches(f.q) },
    });
  if (input.view === "wishes")
    return prisma.wish.count({
      where: {
        ...availableWishes,
        wishlist: visibleLists(id),
        AND: wishMatches(f),
      },
    });
  return prisma.wishlist.count({
    where: { ...visibleLists(id), AND: listMatches(f) },
  });
}

async function owners(input: CollectionQuery, userId: string | null) {
  const keyword = {
    contains: literalSearch(input.q!.replace(/^@(?=.)/, "")),
    mode: "insensitive" as const,
  };
  const saved =
    input.source === "favorites" && userId
      ? favoriteMatches(userId)
      : undefined;
  const eligible: Prisma.WishlistWhereInput = saved
    ? input.view === "wishes"
      ? { wishes: { some: { favorites: { some: saved.wishes } } } }
      : { favorites: { some: saved.lists } }
    : {
        ...visibleLists(userId),
        ...(input.view === "wishes" && { wishes: { some: availableWishes } }),
      };
  const rows = await prisma.user.findMany({
    where: {
      emailVerified: true,
      ownedLists: { some: eligible },
      OR: [{ username: keyword }, { ...publicOwners, name: keyword }],
    },
    select: {
      username: true,
      name: true,
      ownedLists: { where: publicLists, select: { id: true }, take: 1 },
    },
    orderBy: { username: "asc" },
    take: 5,
  });
  return ownerOptions.parse(
    rows.map(({ username, name, ownedLists }) => ({
      username,
      name: ownedLists.length ? name : null,
    })),
  );
}

// Even public results require an authenticated owner outside isolated tests.
export const collections = dailyEndpoint(async (request) => {
  const parsed = query.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) throw new ApiError(400, "invalid_request");
  const input = parsed.data;
  const savedBy =
    input.source === "favorites" ? await verifiedReader(request) : null;
  const id = savedBy ?? (await viewer(request));
  if (input.mode === "owners") return json(await owners(input, id));
  if (input.mode === "count") {
    const total = await (savedBy
      ? favoriteCount(input, savedBy)
      : browseCount(input, id));
    return json(resultCount.parse({ total }));
  }
  const badges = includesProfileSettings(request);
  const totals = includesWishCounts(request);
  const result = savedBy
    ? await favorites(input, savedBy, badges, totals)
    : await browse(input, id, badges, totals);
  return json(
    collectionPage.parse({ counts: null, page: input.page, ...result }),
  );
}, Object.keys(query.shape));

export const picks = dailyEndpoint(
  async (request) => {
    const id = await viewer(request);
    const locale = z
      .enum(locales)
      .safeParse(new URL(request.url).searchParams.get("lang"));
    if (!locale.success) throw new ApiError(400, "invalid_request");
    const rows = await readHomepagePicks(id);
    return json(
      homePicks.parse(
        rows.map((list) => {
          const copy = getCuratedWishlistCopy(list, locale.data);
          return {
            id: list.id,
            title: copy?.title ?? list.title,
            description: copy?.homepageDescription ?? list.description,
            image: image(
              list.image ??
                list.wishes.find((wish) => wish.image)?.image ??
                null,
            ),
          };
        }),
      ),
    );
  },
  ["lang"],
);

const personQuery = z.strictObject({
  username: usernameSchema,
  lang: z.enum(locales),
  page: query.shape.page,
});
export const person = dailyEndpoint(
  async (request) => {
    const user = await viewer(request);
    const parsed = personQuery.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const { username, lang, page } = parsed.data;
    const { lists, hasNextPage } = await discoverLists(
      { owner: username, page: String(page) },
      user,
    );
    // Recheck the public identity after loading the page, including empty later pages.
    const badges = includesProfileSettings(request);
    const totals = includesWishCounts(request);
    const owner = await prisma.user.findFirst({
      where: { ...visibleOwners(user), username },
      select: {
        id: true,
        username: true,
        name: true,
        description: true,
        image: imageSelection,
        showPremiumBadge: true,
        _count: {
          select: {
            premiumGrants: {
              where: activePremiumGrantWhere(),
            },
          },
        },
      },
    });
    if (!owner) throw new ApiError(404, "not_found");
    return json(
      publicProfile.parse({
        ...(user &&
          user !== owner.id &&
          request.headers.get("x-wishlist-reports") === "1" && {
            reportRef: profileReference(owner.id, owner.username),
          }),
        ...(user &&
          includesFavorites(request) && {
            favorite:
              (await readFavoriteIds(user, "person", [owner.username])).length >
              0,
            favoriteRef: profileReference(owner.id, owner.username),
          }),
        name: owner.name,
        username: owner.username,
        description: owner.description,
        ...(badges && {
          premiumBadge:
            owner.showPremiumBadge && owner._count.premiumGrants > 0,
        }),
        image: image(owner.image),
        page,
        hasNextPage,
        items: lists.map((list) => listCard(list, totals, lang)),
      }),
    );
  },
  ["username", "lang", "page"],
);
