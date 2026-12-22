import { z } from "zod";
import {
  guestLinkSchema,
  guestTokenSchema,
} from "@/features/guest/service/schemas";
import { IMAGE_VARIANT_WIDTHS } from "@/features/media/variants";
import { listThemeIds } from "@/features/premium/themes";
import { currencies } from "@/features/wish/utils/money";
import { wishlistIdSchema as id } from "@/features/wishlist/service/schemas";
import { locales } from "@/i18n/config";
import { managementPageSize, maxPage } from "@/utils/pagination";
import { pageResponse } from "./contracts";
import { artwork, productUrl } from "./records";

const page = z.int().min(1).max(maxPage);
const label = guestLinkSchema.shape.label;
const expiresAt = z.iso.datetime();
const confirmed = z.literal(true);
export const linkChange = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create"),
    confirmed,
    label,
    days: z.int().min(1).max(30),
    hidden: z.boolean(),
  }),
  z.strictObject({ action: z.literal("revoke"), confirmed, id }),
]);
export const createdLink = z.strictObject({
  id,
  token: guestTokenSchema,
  expiresAt,
});
export const linkPage = z.strictObject({
  id,
  page,
  totalPages: page,
  hidden: z.boolean(),
  premium: z.boolean(),
  items: z
    .array(
      z.strictObject({
        id,
        label,
        expiresAt,
        expired: z.boolean(),
        revoked: z.boolean(),
      }),
    )
    .max(managementPageSize),
});
const named = z.strictObject({
  id,
  title: z.string().min(1).max(200),
  image: artwork.nullable(),
});
export const cardRequest = z.strictObject({
  locale: z.enum(locales),
  title: named.shape.title,
  access: z.enum(["PUBLIC", "PRIVATE"]),
  sample: z.boolean(),
});
const scoped = { credential: guestTokenSchema, listId: id };
export const guestRead = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("open"), token: guestTokenSchema }),
  z.strictObject({ action: z.literal("list"), ...scoped, page }),
  z.strictObject({ action: z.literal("wish"), ...scoped, wishId: id }),
  z.strictObject({
    action: z.literal("image"),
    ...scoped,
    imageId: id,
    width: z.literal(IMAGE_VARIANT_WIDTHS).nullable(),
  }),
]);
export const guestSession = z.strictObject({ ...scoped, expiresAt });
const wish = named.extend({
  priority: z.int().min(1).max(5).nullable(),
  priceMinor: z.int().nonnegative().nullable(),
  currency: z.enum(currencies).nullable(),
});
export const guestPage = named.extend({
  theme: z.enum(listThemeIds),
  description: z.string().max(2000).nullable(),
  ...pageResponse(wish).shape,
});
export const guestDetail = wish.extend({
  description: z.string().max(4000).nullable(),
  externalUrl: productUrl.nullable(),
});
export type GuestSession = z.infer<typeof guestSession>;
export type GuestPage = z.infer<typeof guestPage>;
export type GuestDetail = z.infer<typeof guestDetail>;
export type LinkChange = z.infer<typeof linkChange>;
export type CardRequest = z.infer<typeof cardRequest>;
