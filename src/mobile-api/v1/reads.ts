import { publicLists } from "@/features/discovery/service/access";
import {
  getCuratedWishlistCopy,
  isCuratedWishlist,
} from "@/features/discovery/service/curated-lists";
import { readFavoriteIds } from "@/features/favorites/service/favorites";
import { readableImage } from "@/features/media/service/media";
import { readImageVariant } from "@/features/media/service/variants";
import { imageSelection, type MediaImage } from "@/features/media/types";
import { requestedImageWidth } from "@/features/media/variants";
import { readPremiumAccess } from "@/features/premium/service/entitlements";
import { readMyReservations } from "@/features/reservation/service/reservations";
import { readCurrentWishes, readWish } from "@/features/wish/service/wishes";
import { listAccess } from "@/features/wishlist/list-access";
import {
  readMyWishlists,
  readWishlist,
  readWishlistWithMembership,
} from "@/features/wishlist/service/lists";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import { readWishCounts } from "@/features/wishlist/service/wish-counts";
import { isLocale } from "@/i18n/config";
import { prisma } from "@/lib/prisma";
import { mobileAccess } from "./access";
import { pageQuery } from "./contracts";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  includesFavorites,
  includesProfileSettings,
  includesWishCounts,
  json,
  ownerEndpoint,
  supportsDailyUse,
  viewer,
  viewingEndpoint,
} from "./http";
import { canAddOwnerWish } from "./owner-list";
import { presentReservation } from "./presenters";
import {
  libraryPage,
  listDetails,
  listsPage,
  ownProfile,
  profileSettings,
  reservationsPage,
  wishDetails,
  wishesPage,
} from "./records";
import { wishSort } from "./wish-actions";

type Context<Keys extends string> = { params: Promise<Record<Keys, string>> };
const missing = () => new ApiError(404, "not_found");
function id(value: string) {
  if (!wishlistIdSchema.safeParse(value).success)
    throw new ApiError(400, "invalid_request");
  return value;
}
function page(request: Request) {
  const value = pageQuery.safeParse(
    new URL(request.url).searchParams.get("page") ?? undefined,
  );
  if (!value.success) throw new ApiError(400, "invalid_request");
  return value.data;
}
function verified(user: { emailVerified: boolean; id: string }) {
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  return user.id;
}
export function image(media: MediaImage | null) {
  if (!media) return null;
  const { id, alt, width, height, variantWidths } = media;
  return { id, alt, width, height, variantWidths };
}
// Earlier clients only understand list and wish sizes. They can still
// read the original avatar (at most 512 px) through the same media gate.
export function portrait(media: MediaImage | null, variants = false) {
  const photo = image(media);
  return photo && !variants ? { ...photo, variantWidths: [] } : photo;
}
type List = NonNullable<Awaited<ReturnType<typeof readWishlist>>>;
function card(
  list: Omit<List, "title" | "canInteract"> & {
    title: string | null;
    availableWishCount?: number;
    reservedWishCount?: number;
  },
  totals: boolean,
) {
  return {
    id: list.id,
    title: list.title,
    ownerUsername: list.owner?.username ?? null,
    theme: list.theme,
    image: image(list.image),
    access: listAccess(list),
    reservationsEnabled: list.reservationsEnabled,
    availableWishCount: list.availableWishCount ?? 0,
    ...(totals && { reservedWishCount: list.reservedWishCount ?? 0 }),
    canManage: list.canManage,
  };
}

export const lists = ownerEndpoint(async ({ user }, request) => {
  const { lists, ...paging } = await readMyWishlists(
    verified(user),
    page(request),
  );
  const totals = includesWishCounts(request);
  const items = lists.map((list) => ({
    ...card(list, totals),
    previewImages: list.image ? [] : list.previewImages.map(image),
  }));
  return json(listsPage.parse({ ...paging, items }));
}, "page");

const includeMembership = (request: Request) =>
  supportsDailyUse() && request.headers.get("X-Wishlist-Membership") === "1";

// Isolate the expanded test views from the installed Owner API contract.
export const library = dailyEndpoint(async (request) => {
  const { user } = await deviceSession(request);
  const { lists, ...paging } = await readMyWishlists(
    verified(user),
    page(request),
    true,
  );
  const previews = request.headers.get("X-Wishlist-Previews") === "1";
  const expanded = includeMembership(request);
  const totals = includesWishCounts(request);
  const items = lists.map((list) =>
    list.title === null
      ? { hidden: true, ...(expanded && { membershipId: list.membership.id }) }
      : {
          ...card(list, totals),
          isOwner: list.isOwner,
          ...(previews && {
            previewImages: list.image ? [] : list.previewImages.map(image),
          }),
        },
  );
  return json(libraryPage.parse({ ...paging, items }));
}, "page");

export const profile = dailyEndpoint(async (request) => {
  const { user } = await deviceSession(request);
  const details = await prisma.user.findFirst({
    where: { id: verified(user), emailVerified: true },
    select: {
      username: true,
      name: true,
      description: true,
      email: true,
      showPremiumBadge: true,
      image: imageSelection,
    },
  });
  if (!details) throw missing();
  const { showPremiumBadge, ...profile } = details;
  if (!includesProfileSettings(request))
    return json(
      ownProfile.parse({ ...profile, image: portrait(details.image) }),
    );
  const access = await readPremiumAccess(user.id);
  return json(
    profileSettings.parse({
      ...profile,
      image: image(profile.image),
      showPremiumBadge,
      premiumActive: access.plan === "PREMIUM",
    }),
  );
});

// Only local clients opt into the additional fields. Installed clients
// validate strict objects and keep their original response shapes.
function discoveryRequest(request: Request) {
  const params = new URL(request.url).searchParams;
  if (!params.size) return;
  const lang = params.get("lang");
  const from = params.get("from");
  if (
    !supportsDailyUse() ||
    !isLocale(lang) ||
    (from !== null && from !== "browse" && from !== "pick")
  )
    throw new ApiError(400, "invalid_request");
  return { lang, from };
}
async function attribution(
  list: List,
  { lang, from }: NonNullable<ReturnType<typeof discoveryRequest>>,
) {
  const curated = isCuratedWishlist(list);
  if (
    (from && (!list.canInteract || listAccess(list) !== "PUBLIC")) ||
    (from === "pick" && !curated)
  )
    throw missing();
  const copy = getCuratedWishlistCopy(list, lang);
  const owner =
    list.canInteract && list.owner && !curated && listAccess(list) === "PUBLIC"
      ? await prisma.user.findFirst({
          where: {
            emailVerified: true,
            username: list.owner.username,
            ownedLists: { some: { id: list.id, ...publicLists } },
          },
          select: { username: true, name: true, image: imageSelection },
        })
      : null;
  return {
    title: copy?.title ?? list.title,
    description: copy?.description ?? list.description,
    curated,
    owner: owner && { ...owner, image: image(owner.image) },
  };
}
const discoveryKeys = ["lang", "from"];
export const list = viewingEndpoint(
  async (user, request, { params }: Context<"listId">) => {
    const discovery = discoveryRequest(request);
    const listId = id((await params).listId);
    const view = await readWishlistWithMembership(listId, user);
    if (!view) throw missing();
    const { details, membershipId } = view;
    const counts = await readWishCounts(user, [listId]);
    const response = json(
      listDetails.parse({
        ...card(
          { ...details, ...counts.get(listId) },
          includesWishCounts(request),
        ),
        ...(user &&
          details.canInteract &&
          includesFavorites(request) && {
            favorite:
              (await readFavoriteIds(user, "list", [listId])).length > 0,
          }),
        description: details.description,
        ...(membershipId && includeMembership(request) && { membershipId }),
        ...(discovery && (await attribution(details, discovery))),
      }),
    );
    // Keep the strict v1 response body compatible with installed read-only builds.
    if (
      user &&
      details.canManage &&
      listAccess(details) === "PRIVATE" &&
      mobileAccess().mode !== "owner-read" &&
      (await canAddOwnerWish(prisma, user, listId))
    )
      response.headers.set("X-Wishlist-Owner-Create", "wish");
    return response;
  },
  discoveryKeys,
);

type Wish = NonNullable<Awaited<ReturnType<typeof readWish>>>;
export function summary(
  wish: Pick<
    Wish,
    "id" | "title" | "priority" | "currency" | "priceMinor" | "image"
  >,
) {
  const { id, title, priority, currency, priceMinor } = wish;
  return {
    id,
    title,
    priority,
    currency,
    priceMinor,
    image: image(wish.image),
  };
}
function presentWish(wish: Wish) {
  const reservation = presentReservation(wish);
  if (!reservation) throw missing();
  return {
    ...summary(wish),
    reservation,
    management: wish.canManage
      ? { hidden: wish.hidden, fulfilled: !!wish.fulfilledAt }
      : null,
  };
}
export const wishes = viewingEndpoint(
  async (user, request, { params }: Context<"listId">) => {
    const listId = id((await params).listId);
    const query = new URL(request.url).searchParams;
    const sort = wishSort.safeParse(query.get("sort") ?? "newest");
    const filtered = ["sort", "fulfilled", "reserved"].some((key) =>
      query.has(key),
    );
    if (
      !sort.success ||
      (filtered && !supportsDailyUse()) ||
      ["fulfilled", "reserved"].some(
        (key) => query.has(key) && query.get(key) !== "1",
      )
    )
      throw new ApiError(400, "invalid_request");
    const fulfilled = query.has("fulfilled");
    const { wishes, ...paging } = await readCurrentWishes(
      listId,
      user,
      page(request),
      {
        sort: sort.data,
        fulfilled,
        reserved: query.has("reserved"),
      },
    );
    const parent = await readWishlist(listId, user);
    if (!parent || (fulfilled && !parent.canManage)) throw missing();
    const response = json(
      wishesPage.parse({ ...paging, items: wishes.map(presentWish) }),
    );
    if (filtered && !fulfilled && parent.canManage) {
      const count = await prisma.wish.count({
        where: {
          wishlistId: listId,
          fulfilledAt: { not: null },
          wishlist: {
            memberships: { some: { userId: user ?? "", role: "ADMIN" } },
            archivedAt: null,
          },
        },
      });
      response.headers.set("X-Wishlist-Fulfilled", String(count));
    }
    return response;
  },
  ["page", "sort", "fulfilled", "reserved"],
);

export const wish = viewingEndpoint(
  async (user, request, { params }: Context<"listId" | "wishId">) => {
    const discovery = discoveryRequest(request);
    const { listId, wishId } = await params;
    const details = await readWish(id(listId), id(wishId), user);
    if (!details) throw missing();
    let credit;
    let hiddenList = false;
    if (discovery) {
      if (
        discovery.from &&
        (details.isReserved || details.hidden || details.fulfilledAt)
      )
        throw missing();
      const parent = await readWishlist(listId, user);
      if (parent) {
        hiddenList = listAccess(parent) === "HIDDEN";
        credit = await attribution(parent, discovery);
      } else if (details.canOpenList || discovery.from) throw missing();
    }
    const response = json(
      wishDetails.parse({
        ...presentWish(details),
        ...(user &&
          details.canInteract &&
          includesFavorites(request) && {
            favorite:
              (await readFavoriteIds(user, "wish", [wishId])).length > 0,
          }),
        wishlist: credit
          ? { id: listId, title: credit.title }
          : details.wishlist,
        ...(credit && { curated: credit.curated, owner: credit.owner }),
        description: details.description,
        externalUrl: details.externalUrl,
      }),
    );
    if (!details.canOpenList)
      response.headers.set("X-Wishlist-Access", "wish-only");
    else if (hiddenList)
      response.headers.set("X-Wishlist-Access", "hidden-list");
    return response;
  },
  discoveryKeys,
);

export const reservations = ownerEndpoint(async ({ user }, request) => {
  const { reservations, ...paging } = await readMyReservations(
    verified(user),
    page(request),
  );
  const items = reservations.map(({ id, groupEnabled, wish }) => ({
    id,
    groupEnabled,
    wishlist: wish.wishlist,
    wish: summary(wish),
  }));
  return json(reservationsPage.parse({ ...paging, items }));
}, "page");

export const media = viewingEndpoint(
  async (user, request, { params }: Context<"id">) => {
    const mediaId = id((await params).id);
    const width = requestedImageWidth(request);
    if (width === undefined) throw new ApiError(400, "invalid_request");
    const source = await readableImage(mediaId, user);
    if (!source || (width !== null && !source.variantWidths.includes(width)))
      throw missing();
    const bytes = await readImageVariant(source, width).catch(() => {
      throw new ApiError(503, "server_error");
    });
    if (!bytes) throw missing();
    try {
      // Storage may be slow. Recheck both the device session and the image access.
      const current = await readableImage(mediaId, await viewer(request));
      if (!current || current.pathname !== source.pathname) throw missing();
      return new Response(bytes as BodyInit, {
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      });
    } catch (error) {
      if (bytes instanceof ReadableStream) await bytes.cancel();
      throw error;
    }
  },
  "w",
);
