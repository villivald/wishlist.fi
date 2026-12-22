import { z } from "zod";
import { listAccessSchema } from "@/features/sharing/service/schemas";
import { wishFieldsSchema } from "@/features/wish/service/schemas";
import { wishDestination } from "@/features/wish/transfer";
import { wishlistIdSchema as id } from "@/features/wishlist/service/schemas";
import { operationKey } from "./contracts";
import { artwork } from "./records";

export const wishSort = z.enum(["newest", "oldest", "priority", "title"]);
export type WishSort = z.infer<typeof wishSort>;
export const wishMode = z.enum(["manage", "move", "copy"]);
const version = z.string().regex(/^[a-f0-9]{64}$/);
export const wishAddress = z.strictObject({ listId: id, wishId: id });
export type WishAddress = z.infer<typeof wishAddress>;
const destination = z.strictObject({
  id,
  title: z.string().min(1).max(200),
  access: listAccessSchema,
  ownerUsername: z.string().max(40).nullable(),
});
export const wishReview = wishAddress.extend({
  version,
  title: z.string().min(1).max(200),
  listTitle: z.string().max(200),
  access: listAccessSchema,
  hidden: z.boolean(),
  fulfilled: z.boolean(),
  reserved: z.boolean(),
  image: artwork.nullable(),
  fields: wishFieldsSchema.strict().nullable(),
  destinations: z.array(destination),
});
export type WishReviewData = z.infer<typeof wishReview>;
const confirmed = z.strictObject({ version, confirmed: z.literal(true) });
export const wishCommand = z.discriminatedUnion("action", [
  wishFieldsSchema.strict().safeExtend({
    action: z.literal("save"),
    version,
    hidden: z.boolean(),
    photoAction: z.enum(["keep", "remove", "replace"]),
    confirmed: z.boolean(),
  }),
  confirmed.extend({
    action: z.enum(["hide", "unhide", "fulfill", "reopen", "delete"]),
  }),
  confirmed.extend({
    action: z.literal("move"),
    destinations: z.array(wishDestination).length(1),
  }),
  confirmed.extend({
    action: z.literal("copy"),
    requestId: operationKey,
    destinations: z.array(wishDestination).min(1),
  }),
]);
export type WishCommand = z.infer<typeof wishCommand>;
export const transferred = z.array(wishAddress).min(1);
