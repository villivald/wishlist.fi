import { z } from "zod";
import {
  emailSchema,
  signInSchema,
  signUpSchema,
} from "@/features/auth/service/schemas";
import { listAccessSchema } from "@/features/sharing/service/schemas";
import {
  wishlistIdSchema,
  wishlistSchema,
} from "@/features/wishlist/service/schemas";
import { locales } from "@/i18n/config";
import { maxPage, pageSize } from "@/utils/pagination";

// Shared by the server and Expo. Keep this module free of server dependencies.
export const signInRequest = signInSchema.strict();

export const appleOptions = z.strictObject({
  action: z.enum(["sign-in", "connect", "connected", "password-setup", "none"]),
});
export const appleStartRequest = z.discriminatedUnion("intent", [
  z.strictObject({ intent: z.literal("sign-in"), locale: z.enum(locales) }),
  z.strictObject({
    intent: z.literal("connect"),
    locale: z.enum(locales),
    password: z.string().min(1).max(128),
  }),
]);
const appleChallenge = z.base64url().length(43);
export const appleStartResponse = z.strictObject({
  state: appleChallenge,
  nonce: appleChallenge,
});
export const appleExchangeRequest = z.strictObject({
  state: appleChallenge,
  authorizationCode: z.string().min(1).max(4096).regex(/^\S+$/),
  identityToken: z.string().min(1).max(16384).regex(/^\S+$/),
});

const googleState = z.string().regex(/^[a-z2-7]{32}$/);
const googleVerifier = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const googleStartRequest = z.discriminatedUnion("intent", [
  z.strictObject({ intent: z.literal("sign-in"), locale: z.enum(locales) }),
  z.strictObject({
    intent: z.literal("connect"),
    locale: z.enum(locales),
    password: z.string().min(1).max(128),
  }),
  z.strictObject({ intent: z.literal("delete"), locale: z.enum(locales) }),
]);
export const googleStartResponse = z.strictObject({
  state: googleState,
  verifier: googleVerifier,
  url: z.url().max(4096),
});
export const googleExchangeRequest = z.strictObject({
  state: googleState,
  verifier: googleVerifier,
  code: z.string().min(1).max(4096),
});
export const googleOptions = z.strictObject({
  clientId: z
    .string()
    .regex(/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/),
  account: z
    .strictObject({ hasPassword: z.boolean(), googleConnected: z.boolean() })
    .nullable(),
});

const challenge = z.string().max(2048);
export const registrationRequest = signUpSchema
  .safeExtend({
    locale: z.enum(locales),
    challenge,
  })
  .strict();
export const passwordSetupRequest = z.strictObject({});
export const recoveryRequest = z.strictObject({
  email: emailSchema,
  challenge,
});
export const resendRequest = z.strictObject({ challenge });
export const verificationRequest = z.strictObject({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{8}$/),
});
export const challengeAction = z.enum([
  "sign_up",
  "verification_resend",
  "password_recovery",
]);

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
      "google_failed",
      "google_link_required",
      "apple_failed",
      "apple_link_required",
      "incorrect_password",
      "invalid_code",
      "challenge_failed",
      "registration_failed",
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
