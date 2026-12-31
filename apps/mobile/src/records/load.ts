import { wishSort, type WishSort } from "@/mobile-api/v1/wish-actions";
import type { CollectionQuery } from "@/mobile-api/v1/collection-query";
import { encodeBase64 } from "@oslojs/encoding";
import type { z } from "zod";
import { usernameSchema } from "@/features/auth/service/schemas";
import type { Locale } from "@/i18n/config";
import { MAX_IMAGE_BYTES } from "@/features/media/types";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import { pageQuery } from "@/mobile-api/v1/contracts";
import {
  artwork,
  collectionPage,
  ownerOptions,
  resultCount,
  homePicks,
  publicProfile,
  type Category,
  listDetails,
  libraryPage,
  listsPage,
  reservationsPage,
  wishDetails,
  wishesPage,
} from "@/mobile-api/v1/records";

export type Artwork = z.infer<typeof artwork>;
export type Filters = Pick<
  CollectionQuery,
  "owner" | "reservable" | "sort" | "priority" | "currency" | "min" | "max"
>;
export type CollectionTarget = ({ kind: "browse" } | { kind: "favorites" }) & {
  page: number;
  view?: Category;
  q?: string;
} & Filters;
type DiscoverySource = { from?: "browse" | "pick"; previewLocale?: Locale };
export type Destination =
  | { kind: "person"; username: string; page: number }
  | CollectionTarget
  | { kind: "lists"; page: number; shared?: boolean }
  | { kind: "reservations"; page: number }
  | ({
      kind: "list";
      listId: string;
      page: number;
      sort?: WishSort;
      onlyReserved?: boolean;
      fulfilledPage?: number;
    } & DiscoverySource)
  | ({ kind: "wish"; listId: string; wishId: string } & DiscoverySource);
export type ReadTarget =
  | Destination
  | ({ kind: "listMenu"; listId: string } & DiscoverySource)
  | { kind: "picks" }
  | { kind: "preview"; mode: "count" | "owners"; target: CollectionTarget };

export function screenKey(target: Destination) {
  // A new native text field on every query would discard the keyboard and
  // any partially composed characters. The result is keyed separately.
  // The shared filter updates the rows on the same My lists page.
  if (target.kind === "list")
    return JSON.stringify([
      target.kind,
      target.listId,
      target.from,
      target.previewLocale,
      target.page,
    ]);
  if (target.kind === "lists") return `lists-${target.page}`;
  return target.kind === "favorites" || target.kind === "browse"
    ? target.kind
    : JSON.stringify(target);
}

export function collectionPath(
  target: CollectionTarget,
  locale?: Locale,
  mode?: "count" | "owners",
) {
  const params = new URLSearchParams({
    source: target.kind,
    page: String(target.page),
  });
  if (target.view) params.set("view", target.view);
  for (const key of [
    "owner",
    "q",
    "reservable",
    "sort",
    "priority",
    "currency",
    "min",
    "max",
  ] as const) {
    const value = target[key]?.trim();
    if (value) params.set(key, value);
  }
  if (locale) params.set("lang", locale);
  if (mode || locale) params.set("mode", mode ?? "pages");
  return `collections?${params}`;
}
type Get = (path: string) => Promise<Response>;
export type Content = Awaited<ReturnType<typeof loadRecords>>;

export type ListRow = Extract<
  Content,
  { kind: "lists" }
>["collection"]["items"][number];
// Only the mounted My lists screen can reuse its own rows during a filter
// change. Shared and hidden memberships always require the new response.
export function ownRowsDuringSwitch(
  current: ReadTarget,
  previous: ReadTarget,
  rows: readonly ListRow[],
) {
  if (
    current === previous ||
    current.kind !== "lists" ||
    previous.kind !== "lists" ||
    previous.page !== 1 ||
    current.page !== 1
  )
    return;
  return rows.filter(
    (row) => !("hidden" in row) && (!("isOwner" in row) || row.isOwner),
  );
}

async function read<T>(get: Get, path: string, schema: z.ZodType<T>) {
  const response = await get(path);
  return schema.parse(await response.json());
}

export async function loadRecords(
  get: Get,
  target: ReadTarget,
  locale?: Locale,
) {
  function detailQuery(source?: DiscoverySource["from"]) {
    return locale ? `?lang=${locale}${source ? `&from=${source}` : ""}` : "";
  }
  if (target.kind === "preview") {
    const path = collectionPath(target.target, locale, target.mode);
    if (target.mode === "owners")
      return {
        kind: "owners",
        owners: await read(get, path, ownerOptions),
      } as const;
    return { kind: "count", ...(await read(get, path, resultCount)) } as const;
  }
  if (target.kind === "picks") {
    const items = await read(get, `picks?lang=${locale ?? "en"}`, homePicks);
    return { kind: "picks", items } as const;
  }
  const kind = target.kind;
  if (kind === "wish") {
    const parent = wishlistIdSchema.parse(target.listId);
    const id = wishlistIdSchema.parse(target.wishId);
    const response = await get(
      `lists/${parent}/wishes/${id}${detailQuery(target.from)}`,
    );
    const wish = wishDetails.parse(await response.json());
    if (wish.id !== id || wish.wishlist.id !== parent)
      throw new Error("Unexpected wish");
    const access = response.headers.get("X-Wishlist-Access");
    return {
      kind,
      wish,
      ...(access === "wish-only" && { wishOnly: true }),
      ...(access === "hidden-list" && { hiddenList: true }),
    } as const;
  }
  if (kind === "listMenu") {
    // Checking a card's actions needs the list permissions, never a page of wishes.
    const id = wishlistIdSchema.parse(target.listId);
    const list = await read(
      get,
      `lists/${id}${detailQuery(target.from)}`,
      listDetails,
    );
    if (list.id !== id) throw new Error("Unexpected list");
    return { kind, list } as const;
  }
  const page = pageQuery.parse(String(target.page));
  if (kind === "person") {
    const username = usernameSchema.parse(target.username);
    const profile = await read(
      get,
      `people?username=${username}&page=${page}&lang=${locale ?? "en"}`,
      publicProfile,
    );
    if (profile.username !== username || profile.page !== page)
      throw new Error("Unexpected profile");
    return { kind: "person", profile } as const;
  }
  if (kind === "browse" || kind === "favorites") {
    const collection = await read(
      get,
      collectionPath(target, locale),
      collectionPage,
    );
    if (
      collection.page !== page ||
      (target.view && collection.view !== target.view) ||
      (target.kind === "favorites") !== !!collection.counts
    )
      throw new Error("Unexpected collection");
    return { kind: "collection", collection } as const;
  }
  if (kind === "list") {
    const id = wishlistIdSchema.parse(target.listId);
    const order = locale
      ? `&sort=${wishSort.parse(target.sort ?? "newest")}`
      : "";
    const path = `lists/${id}/wishes?page=`;
    const [list, current, fulfilled] = await Promise.all([
      get(`lists/${id}${detailQuery(target.from)}`).then(async (response) => ({
        ...listDetails.parse(await response.json()),
        canAddOwnerWish:
          response.headers.get("X-Wishlist-Owner-Create") === "wish",
      })),
      get(
        `${path}${page}${order}${locale && target.onlyReserved ? "&reserved=1" : ""}`,
      ).then(async (response) => ({
        collection: wishesPage.parse(await response.json()),
        count: Number(response.headers.get("X-Wishlist-Fulfilled") ?? 0),
      })),
      locale && target.fulfilledPage && !target.onlyReserved
        ? read(
            get,
            `${path}${pageQuery.parse(String(target.fulfilledPage))}${order}&fulfilled=1`,
            wishesPage,
          )
        : undefined,
    ]);
    const { collection, count } = current;
    if (
      list.id !== id ||
      collection.page !== page ||
      (fulfilled &&
        (!list.canManage || fulfilled.page !== target.fulfilledPage))
    )
      throw new Error("Unexpected list");
    return {
      kind,
      list,
      collection,
      ...(list.canManage && count > 0 && { fulfilledCount: count }),
      ...(fulfilled && { fulfilled }),
    } as const;
  }
  if (kind === "lists") {
    const collection = target.shared
      ? await read(get, `library?page=${page}`, libraryPage)
      : await read(get, `lists?page=${page}`, listsPage);
    if (collection.page !== page) throw new Error("Unexpected page");
    return { kind, collection } as const;
  }
  const collection = await read(
    get,
    `reservations?page=${page}`,
    reservationsPage,
  );
  if (collection.page !== page) throw new Error("Unexpected page");
  return { kind, collection } as const;
}

// Only the session controller sends credentials. The image view receives bytes
// through a temporary data URI, never an authenticated URL or a file on disk.
export function loadArtwork(get: Get, source: Artwork, size: number) {
  return loadImageVariant(
    (id, width) => get(`media/${id}${width ? `?w=${width}` : ""}`),
    source,
    size,
  );
}

export async function loadImageVariant(
  get: (id: string, width: number | null) => Promise<Response>,
  source: Artwork,
  size: number,
) {
  const { id, variantWidths } = artwork.parse(source);
  const width = variantWidths.filter((w) => w >= size).sort((a, b) => a - b)[0];
  const response = await get(id, width ?? null);
  if (
    response.headers.get("content-type") !== "image/webp" ||
    Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES
  )
    throw new Error("Invalid image");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES)
    throw new Error("Invalid image");
  return `data:image/webp;base64,${encodeBase64(bytes)}`;
}
