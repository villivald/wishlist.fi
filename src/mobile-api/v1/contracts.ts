import { z } from "zod";
import { signInSchema } from "@/features/auth/service/schemas";
import { listAccessSchema } from "@/features/sharing/service/schemas";
import {
  wishlistIdSchema,
  wishlistSchema,
} from "@/features/wishlist/service/schemas";
import { locales } from "@/i18n/config";
import { maxPage, pageSize } from "@/utils/pagination";

// Shared by the server and Expo. Keep this module free of server dependencies.
export const signInRequest = signInSchema.strict();

export const sessionResponse = z.strictObject({
  user: z.strictObject({
    id: wishlistIdSchema,
    username: z.string().min(1).max(40),
    emailVerified: z.boolean(),
    locale: z.enum(locales),
  }),
  expiresAt: z.iso.datetime(),
});

export const signInResponse = sessionResponse.extend({
  token: z.string().regex(/^[a-z2-7]{32}$/),
});

export const createListRequest = z.strictObject({
  ...wishlistSchema.shape,
  // Require the client to send both choices even when displaying defaults.
  access: listAccessSchema,
  reservationsEnabled: z.boolean(),
});

export const pageQuery = z
  .string()
  .regex(/^[1-9]\d{0,4}$/)
  .transform(Number)
  .pipe(z.int().max(maxPage))
  .prefault("1");

export const pageResponse = <T extends z.ZodType>(item: T) =>
  z.strictObject({
    items: z.array(item).max(pageSize),
    page: z.int().min(1).max(maxPage),
    totalPages: z.int().min(1).max(maxPage),
    hasNextPage: z.boolean(),
  });

export const operationKey = z.uuidv4();
export const reserveRequest = z.strictObject({});
export const createdResponse = z.strictObject({ id: wishlistIdSchema });

// Only attached to a wish that the caller can still read.
export const reservationSummary = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("available") }),
  z.strictObject({ state: z.literal("disabled") }),
  z.strictObject({
    state: z.literal("reserved"),
    reservationId: wishlistIdSchema,
  }),
  z.strictObject({ state: z.literal("mine"), reservationId: wishlistIdSchema }),
  z.strictObject({
    state: z.literal("group"),
    reservationId: wishlistIdSchema,
  }),
]);

export const errorResponse = z.strictObject({
  error: z.strictObject({
    code: z.enum([
      "invalid_request",
      "invalid_credentials",
      "session_required",
      "verification_required",
      "premium_required",
      "not_found",
      "unavailable",
      "operation_conflict",
      "stale_version",
      "too_large",
      "unsupported_media_type",
      "rate_limited",
      "server_error",
    ]),
  }),
});
