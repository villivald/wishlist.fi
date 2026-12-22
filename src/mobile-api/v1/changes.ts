import { z } from "zod";
import {
  externalUrlSchema,
  normalizeWish,
  wishFieldsSchema,
} from "@/features/wish/service/schemas";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";

export const changeKind = z.enum([
  "list",
  "wish",
  "reserve",
  "cancel",
  "revoke",
]);
export const receipt = z.strictObject({
  kind: changeKind,
  id: wishlistIdSchema,
  listId: wishlistIdSchema,
  wishId: wishlistIdSchema.nullable(),
});
export const createWishRequest = wishFieldsSchema
  .strict()
  .transform(normalizeWish);
export const suggestionRequest = z.strictObject({
  listId: wishlistIdSchema,
  url: externalUrlSchema.refine(Boolean),
});
export const retryWindow = 24 * 60 * 60 * 1000;
