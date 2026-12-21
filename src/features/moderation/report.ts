import { z } from "zod";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";

export const reportReasons = [
  "harassment",
  "unsafe",
  "privacy",
  "spam",
  "other",
] as const;
export const reportKinds = [
  "profile",
  "list",
  "wish",
  "image",
  "invitation",
  "groupInvitation",
] as const;
export const reportInput = z.strictObject({
  kind: z.enum(reportKinds),
  targetId: wishlistIdSchema,
  reason: z.enum(reportReasons),
  note: z
    .string()
    .trim()
    .max(500)
    .refine((note) => !note.includes("\0")),
});
export type ReportInput = z.infer<typeof reportInput>;
export type ReportTarget = Pick<ReportInput, "kind" | "targetId">;
export type ReportResult = "sent" | "unavailable" | "limited" | "retry";
