import { z } from "zod";
import { usernameSchema } from "@/features/auth/service/schemas";
import {
  AVATAR_VARIANT_WIDTHS,
  IMAGE_VARIANT_WIDTHS,
} from "@/features/media/variants";
import { listThemeIds } from "@/features/premium/themes";
import {
  listAccessSchema,
  visibilitySchema,
} from "@/features/sharing/service/schemas";
import { currencies } from "@/features/wish/utils/money";
import { wishlistIdSchema as id } from "@/features/wishlist/service/schemas";
import { maxSearchPage, pageSize } from "@/utils/pagination";
import {
  createListRequest,
  pageResponse,
  reservationSummary,
} from "./contracts";

export const artwork = z.strictObject({
  id,
  alt: z.string().max(300),
  width: z.int().positive(),
  height: z.int().positive(),
  variantWidths: z.union([
    z.array(z.literal(IMAGE_VARIANT_WIDTHS)).max(IMAGE_VARIANT_WIDTHS.length),
    z.array(z.literal(AVATAR_VARIANT_WIDTHS)).max(AVATAR_VARIANT_WIDTHS.length),
  ]),
});
const parent = z.strictObject({ id, title: z.string().min(1).max(200) });
const listCard = parent.extend({
  ownerUsername: z.string().min(1).max(40).nullable(),
  theme: z.enum(listThemeIds),
  image: artwork.nullable(),
  access: listAccessSchema,
  reservationsEnabled: z.boolean(),
  availableWishCount: z.int().nonnegative(),
  reservedWishCount: z.int().nonnegative().optional(),
  canManage: z.boolean(),
});
export const listsPage = pageResponse(
  listCard.extend({ previewImages: z.array(artwork).max(3) }),
);
export const libraryPage = pageResponse(
  z.union([
    z.strictObject({ hidden: z.literal(true), membershipId: id.optional() }),
    listCard.extend({
      isOwner: z.boolean(),
      previewImages: z.array(artwork).max(3).optional(),
    }),
  ]),
);
export const ownProfile = z.strictObject({
  name: z.string().max(80).nullable(),
  username: usernameSchema,
  email: z.string().max(254),
  description: z.string().max(1000).nullable(),
  image: artwork.nullable(),
});
export const profileSettings = ownProfile.extend({
  premiumActive: z.boolean(),
  showPremiumBadge: z.boolean(),
});
const byline = z.strictObject({
  username: usernameSchema,
  name: z.string().max(80).nullable(),
  image: artwork.nullable(),
});
const attribution = {
  owner: byline.nullable().optional(),
  curated: z.boolean().optional(),
};
export const leaveRequest = z.strictObject({
  membershipId: id,
  access: listAccessSchema,
  canManage: z.boolean(),
  confirmed: z.literal(true),
});
export type LeaveRequest = z.infer<typeof leaveRequest>;
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const listSettings = parent.extend({
  description: z.string().max(2000).nullable(),
  access: listAccessSchema,
  visibility: visibilitySchema,
  reservationsEnabled: z.boolean(),
  theme: z.enum(listThemeIds),
  image: artwork.nullable(),
  premiumActive: z.boolean(),
  version: revision,
});
const reviewFields = {
  version: revision,
  access: listAccessSchema,
  reservationsEnabled: z.boolean(),
};
export const reviewRequest = z.strictObject({
  ...reviewFields,
  action: z.literal("review"),
});
export const listReview = z.strictObject({
  confirmation: revision,
  titles: z.array(z.string().max(200)),
  guestLinks: z.int().nonnegative(),
});
export const settingsSave = createListRequest.extend({
  ...reviewFields,
  action: z.literal("save"),
  theme: z.enum(listThemeIds),
  photoAction: z.enum(["keep", "replace", "remove"]),
  confirmation: revision.optional(),
});
export const settingsAction = z.discriminatedUnion("action", [
  reviewRequest,
  settingsSave,
  z.strictObject({
    action: z.literal("delete"),
    version: revision,
    confirmed: z.literal(true),
  }),
]);
export type ListSettings = z.infer<typeof listSettings>;
export type ListReview = z.infer<typeof listReview>;
export type SettingsSave = z.infer<typeof settingsSave>;
export type SettingsAction = z.infer<typeof settingsAction>;
const favorite = z.boolean().optional();
export const favoriteChange = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("list"), targetId: id, saved: z.boolean() }),
  z.strictObject({
    kind: z.literal("wish"),
    targetId: id,
    listId: id,
    saved: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("person"),
    targetId: usernameSchema,
    profileRef: id,
    saved: z.boolean(),
  }),
]);
export type FavoriteChange = z.infer<typeof favoriteChange>;
export const listDetails = listCard.extend({
  favorite,
  membershipId: id.optional(),
  ...attribution,
  description: z.string().max(2000).nullable(),
});
export const productUrl = z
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
  favorite,
  ...attribution,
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

// Collection cards link to a fresh detail read. They carry no action IDs.
export const category = z.enum(["lists", "wishes", "people"]);
export type Category = z.infer<typeof category>;
const count = z.int().nonnegative();
export const resultCount = z.strictObject({ total: count });
export const ownerOptions = z
  .array(
    z.strictObject({ username: usernameSchema, name: z.string().nullable() }),
  )
  .max(5);
const collectionFields = {
  totalPages: z.int().min(1).max(maxSearchPage).optional(),
  page: z.int().min(1).max(maxSearchPage),
  hasNextPage: z.boolean(),
  counts: z
    .strictObject({ lists: count, wishes: count, people: count })
    .nullable(),
};
const discoveryCard = listCard.omit({ canManage: true }).extend({
  featured: z.boolean(),
  previewImages: z.array(artwork).max(3).optional(),
});
export const homePicks = z
  .array(
    parent.extend({
      description: z.string().max(2000).nullable(),
      image: artwork.nullable(),
    }),
  )
  .max(3);
export const publicProfile = byline.extend({
  favorite,
  favoriteRef: id.optional(),
  reportRef: id.optional(),
  premiumBadge: z.boolean().optional(),
  description: z.string().max(1000).nullable(),
  page: collectionFields.page,
  hasNextPage: z.boolean(),
  items: z.array(discoveryCard).max(pageSize),
});
export const collectionPage = z.discriminatedUnion("view", [
  z.strictObject({
    ...collectionFields,
    view: z.literal("lists"),
    items: z.array(discoveryCard),
  }),
  z.strictObject({
    ...collectionFields,
    view: z.literal("wishes"),
    items: z
      .array(
        wishCard.omit({ management: true, reservation: true }).extend({
          listId: id,
          ownerUsername: listCard.shape.ownerUsername,
          status: z.enum(["available", "disabled", "reserved", "mine"]),
        }),
      )
      .max(pageSize),
  }),
  z.strictObject({
    ...collectionFields,
    view: z.literal("people"),
    items: z
      .array(
        byline.extend({
          publicListCount: count,
          premiumBadge: z.boolean().optional(),
        }),
      )
      .max(pageSize),
  }),
]);
