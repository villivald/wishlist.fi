import { z } from "zod";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";

export const blockTarget = z.strictObject({
  kind: z.enum([
    "profile",
    "invitation",
    "groupInvitation",
    "membership",
    "participant",
  ]),
  targetId: wishlistIdSchema,
  username: z.string().min(1).max(40),
});
export const blockChange = z.discriminatedUnion("action", [
  blockTarget.extend({ action: z.literal("block") }),
  z.strictObject({ action: z.literal("unblock"), id: wishlistIdSchema }),
]);
export const blockedPage = z.strictObject({
  accounts: z
    .array(
      z.strictObject({
        id: wishlistIdSchema,
        username: z.string().min(1).max(40),
      }),
    )
    .max(20),
  more: z.boolean(),
});
export type BlockTarget = z.infer<typeof blockTarget>;
export type BlockChange = z.infer<typeof blockChange>;
export type BlockedPage = z.infer<typeof blockedPage>;
export type BlockResult = "saved" | "unavailable" | "limited" | "retry";
