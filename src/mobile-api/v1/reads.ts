import { readableImage } from "@/features/media/service/media";
import { readImageVariant } from "@/features/media/service/variants";
import type { MediaImage } from "@/features/media/types";
import { requestedImageWidth } from "@/features/media/variants";
import { readMyReservations } from "@/features/reservation/service/reservations";
import { readCurrentWishes, readWish } from "@/features/wish/service/wishes";
import { listAccess } from "@/features/wishlist/list-access";
import {
  readMyWishlists,
  readWishlist,
} from "@/features/wishlist/service/lists";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import { readWishCounts } from "@/features/wishlist/service/wish-counts";
import { prisma } from "@/lib/prisma";
import { mobileAccess } from "./access";
import { pageQuery } from "./contracts";
import { ApiError, json, ownerEndpoint, viewer, viewingEndpoint } from "./http";
import { canAddOwnerWish } from "./owner-list";
import { presentReservation } from "./presenters";
import {
  listDetails,
  listsPage,
  reservationsPage,
  wishDetails,
  wishesPage,
} from "./records";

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
function image(media: MediaImage | null) {
  if (!media) return null;
  const { id, alt, width, height, variantWidths } = media;
  return { id, alt, width, height, variantWidths };
}
type List = NonNullable<Awaited<ReturnType<typeof readWishlist>>>;
function card(
  list: Omit<List, "title"> & { title: string | null },
  availableWishCount: number,
) {
  return {
    id: list.id,
    title: list.title,
    ownerUsername: list.owner?.username ?? null,
    theme: list.theme,
    image: image(list.image),
    access: listAccess(list),
    reservationsEnabled: list.reservationsEnabled,
    availableWishCount,
    canManage: list.canManage,
  };
}

export const lists = ownerEndpoint(async ({ user }, request) => {
  const { lists, ...paging } = await readMyWishlists(
    verified(user),
    page(request),
  );
  const items = lists.map((list) => ({
    ...card(list, list.availableWishCount),
    previewImages: list.image ? [] : list.previewImages.map(image),
  }));
  return json(listsPage.parse({ ...paging, items }));
}, "page");

export const list = viewingEndpoint(
  async (user, _request, { params }: Context<"listId">) => {
    const listId = id((await params).listId);
    const details = await readWishlist(listId, user);
    if (!details) throw missing();
    const counts = await readWishCounts(user, [listId]);
    const response = json(
      listDetails.parse({
        ...card(details, counts.get(listId)?.availableWishCount ?? 0),
        description: details.description,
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
);

type Wish = NonNullable<Awaited<ReturnType<typeof readWish>>>;
function summary(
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
    const { wishes, ...paging } = await readCurrentWishes(
      listId,
      user,
      page(request),
    );
    // An inaccessible parent must not look like a readable empty collection.
    if (!(await readWishlist(listId, user))) throw missing();
    return json(
      wishesPage.parse({ ...paging, items: wishes.map(presentWish) }),
    );
  },
  "page",
);

export const wish = viewingEndpoint(
  async (user, _request, { params }: Context<"listId" | "wishId">) => {
    const { listId, wishId } = await params;
    const details = await readWish(id(listId), id(wishId), user);
    if (!details) throw missing();
    return json(
      wishDetails.parse({
        ...presentWish(details),
        wishlist: details.wishlist,
        description: details.description,
        externalUrl: details.externalUrl,
      }),
    );
  },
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
