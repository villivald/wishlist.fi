import { z } from "zod";
import { IMAGE_VARIANT_WIDTHS } from "@/features/media/variants";
import { listThemeIds } from "@/features/premium/themes";
import { listAccessSchema } from "@/features/sharing/service/schemas";
import { currencies } from "@/features/wish/utils/money";
import { wishlistIdSchema as id } from "@/features/wishlist/service/schemas";
import { pageResponse, reservationSummary } from "./contracts";

export const artwork = z.strictObject({
  id,
  alt: z.string().max(300),
  width: z.int().positive(),
  height: z.int().positive(),
  variantWidths: z
    .array(z.literal(IMAGE_VARIANT_WIDTHS))
    .max(IMAGE_VARIANT_WIDTHS.length),
});
const parent = z.strictObject({ id, title: z.string().min(1).max(200) });
const listCard = parent.extend({
  ownerUsername: z.string().min(1).max(40).nullable(),
  theme: z.enum(listThemeIds),
  image: artwork.nullable(),
  access: listAccessSchema,
  reservationsEnabled: z.boolean(),
  availableWishCount: z.int().nonnegative(),
  canManage: z.boolean(),
});
export const listsPage = pageResponse(
  listCard.extend({ previewImages: z.array(artwork).max(3) }),
);
export const listDetails = listCard.extend({
  description: z.string().max(2000).nullable(),
});
const productUrl = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password;
  });
const wishCard = parent.extend({
  image: artwork.nullable(),
  priceMinor: z.int().nonnegative().nullable(),
  currency: z.enum(currencies).nullable(),
  priority: z.int().min(1).max(5).nullable(),
  reservation: reservationSummary,
  management: z
    .strictObject({ hidden: z.boolean(), fulfilled: z.boolean() })
    .nullable(),
});
export const wishesPage = pageResponse(wishCard);
export const wishDetails = wishCard.extend({
  description: z.string().max(4000).nullable(),
  externalUrl: productUrl.nullable(),
  wishlist: parent,
});
export const reservationsPage = pageResponse(
  z.strictObject({
    id,
    groupEnabled: z.boolean(),
    wishlist: parent,
    wish: wishCard.omit({ management: true, reservation: true }),
  }),
);
