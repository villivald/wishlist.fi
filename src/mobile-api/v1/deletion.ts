import { revalidatePath } from "next/cache";
import {
  deleteAccount,
  readDeletionImpact,
} from "@/features/account/service/account";
import {
  AppleAuthError,
  createAppleRequest,
} from "@/features/auth/service/apple";
import { localAppleProvider } from "@/features/auth/service/apple-grants";
import {
  appleAction,
  claimAppleRequest,
} from "@/features/auth/service/apple-sessions";
import {
  hasRecentGoogleConfirmation,
  readAccountSecurity,
} from "@/features/auth/service/google";
import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { AuthError, RateLimitError } from "@/features/auth/service/security";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/utils/crypto";
import { appleStartResponse } from "./contracts";
import {
  appleDeletionStart,
  deletionRequest,
  deletionReview,
} from "./deletion-contracts";
import {
  ApiError,
  deviceSession,
  done,
  endpoint,
  json,
  readJsonBody,
} from "./http";

async function account(request: Request) {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const security = await readAccountSecurity(user.id);
  const method = security.hasPassword
    ? "password"
    : security.googleConnected
      ? "google"
      : (await appleAction(user.id)) === "password-setup"
        ? "apple"
        : "setup";
  return { user, session, method };
}

export const review = endpoint(async (request) => {
  const { user, session, method } = await account(request);
  const impact = await readDeletionImpact(user.id, session.id);
  return json(
    deletionReview.parse({
      ...impact,
      method,
      googleConfirmed:
        method === "google" &&
        hasRecentGoogleConfirmation(session.googleReauthenticatedAt),
    }),
  );
});

// A deletion challenge cannot be exchanged for sign-in or account linking.
const deletionState = (state: string) => `delete:${state}`;
async function appleProvider(sessionId: string) {
  const provider = await localAppleProvider(async (state) => ({
    ...(await claimAppleRequest(deletionState(state), sessionId)),
    state,
  }));
  if (!provider) throw new ApiError(409, "unavailable");
  return provider;
}
export const startApple = endpoint(async (request) => {
  const { session, method } = await account(request);
  if (method !== "apple") throw new ApiError(409, "unavailable");
  const { locale } = await readJsonBody(request, appleDeletionStart);
  await limitSourceRequest("apple-start", 30);
  await appleProvider(session.id);
  const { state, nonce, expiresAt } = createAppleRequest();
  await prisma.appleAuthRequest.create({
    data: {
      stateHash: hashToken(deletionState(state)),
      locale,
      nonce,
      expiresAt,
      sessionId: session.id,
    },
  });
  return json(appleStartResponse.parse({ state, nonce }), 201);
});

export const remove = endpoint(async (request) => {
  const { user, session, method } = await account(request);
  const input = await readJsonBody(request, deletionRequest, 24000);
  if (method !== input.method) throw new ApiError(409, "stale_version");
  await limitSourceRequest("account-delete");
  try {
    let apple;
    if (input.method === "apple") {
      const provider = await appleProvider(session.id);
      const proof = await provider.exchange({
        state: input.state,
        identityToken: input.identityToken,
        authorizationCode: input.authorizationCode,
      });
      apple = {
        subject: proof.identity.subject,
        encryptedGrant: proof.encryptedGrant,
        expiresAt: proof.request.expiresAt,
      };
    }
    await deleteAccount(user.id, session.id, input, { apple });
  } catch (error) {
    if (error instanceof RateLimitError) throw error;
    if (error instanceof AppleAuthError)
      throw new ApiError(400, "apple_failed");
    if (error instanceof AuthError) {
      if (error.message === "Incorrect current password")
        throw new ApiError(400, "incorrect_password");
      if (error.message.startsWith("Your session expired"))
        throw new ApiError(401, "session_required");
      if (error.message.startsWith("Confirm with Apple"))
        throw new ApiError(400, "apple_failed");
      throw new ApiError(409, "stale_version");
    }
    throw error;
  }
  revalidatePath("/", "layout");
  return done();
});
