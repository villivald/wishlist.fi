import { encodeBase64 } from "@oslojs/encoding";
import type { z } from "zod";
import { MAX_IMAGE_BYTES } from "@/features/media/types";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import { pageQuery } from "@/mobile-api/v1/contracts";
import {
  artwork,
  listDetails,
  listsPage,
  reservationsPage,
  wishDetails,
  wishesPage,
} from "@/mobile-api/v1/records";

export type Artwork = z.infer<typeof artwork>;
export type Destination =
  | { kind: "lists" | "reservations"; page: number }
  | { kind: "list"; listId: string; page: number }
  | { kind: "wish"; listId: string; wishId: string };
type Get = (path: string) => Promise<Response>;
export type Content = Awaited<ReturnType<typeof loadRecords>>;

async function read<T>(get: Get, path: string, schema: z.ZodType<T>) {
  const response = await get(path);
  return schema.parse(await response.json());
}

export async function loadRecords(get: Get, target: Destination) {
  const kind = target.kind;
  if (kind === "wish") {
    const parent = wishlistIdSchema.parse(target.listId);
    const id = wishlistIdSchema.parse(target.wishId);
    const wish = await read(get, `lists/${parent}/wishes/${id}`, wishDetails);
    if (wish.id !== id || wish.wishlist.id !== parent)
      throw new Error("Unexpected wish");
    return { kind, wish } as const;
  }
  const page = pageQuery.parse(String(target.page));
  if (kind === "list") {
    const id = wishlistIdSchema.parse(target.listId);
    const [list, collection] = await Promise.all([
      get(`lists/${id}`).then(async (response) => ({
        ...listDetails.parse(await response.json()),
        canAddOwnerWish:
          response.headers.get("X-Wishlist-Owner-Create") === "wish",
      })),
      read(get, `lists/${id}/wishes?page=${page}`, wishesPage),
    ]);
    if (list.id !== id || collection.page !== page)
      throw new Error("Unexpected list");
    return { kind, list, collection } as const;
  }
  if (kind === "lists") {
    const collection = await read(get, `lists?page=${page}`, listsPage);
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
export async function loadArtwork(get: Get, source: Artwork, size: number) {
  const { id, variantWidths } = artwork.parse(source);
  const width = variantWidths.filter((w) => w >= size).sort((a, b) => a - b)[0];
  const response = await get(`media/${id}${width ? `?w=${width}` : ""}`);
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
