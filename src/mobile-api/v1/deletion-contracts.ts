import { z } from "zod";
import { deleteAccountSchema } from "@/features/account/service/schemas";
import { usernameSchema } from "@/features/auth/service/schemas";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import { locales } from "@/i18n/config";
import { appleExchangeRequest } from "./contracts";
const count = z.int().nonnegative();
export const deletionReview = z.strictObject({
  method: z.enum(["password", "google", "apple", "setup"]),
  googleConfirmed: z.boolean(),
  impactToken: deleteAccountSchema.shape.impactToken,
  archiveCount: count,
  deleteCount: count,
  wishCount: count,
  imageCount: count,
  transferCount: count,
  listCount: count,
  membershipCount: count,
  reservationCount: count,
  groupCount: count,
  organizedCount: count,
  subscriptionCount: count,
  checkoutCount: count,
  lists: z
    .array(
      z.strictObject({
        id: wishlistIdSchema,
        action: z.enum(["delete", "archive", "transfer"]),
        title: z.string(),
        successor: usernameSchema.nullable(),
      }),
    )
    .max(20),
});
const required = deleteAccountSchema.omit({ password: true }).shape;
export const deletionRequest = z.discriminatedUnion("method", [
  z.strictObject({
    ...required,
    method: z.literal("password"),
    password: deleteAccountSchema.shape.password.unwrap(),
  }),
  z.strictObject({ ...required, method: z.literal("google") }),
  z.strictObject({
    ...required,
    method: z.literal("apple"),
    ...appleExchangeRequest.shape,
  }),
]);
export const appleDeletionStart = z.strictObject({ locale: z.enum(locales) });
export type DeletionReview = z.infer<typeof deletionReview>;
export type DeletionRequest = z.infer<typeof deletionRequest>;
