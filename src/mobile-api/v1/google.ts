import { requestVerificationEmail } from "@/features/auth/service/email-requests";
import {
  createGoogleRequest,
  exchangeGoogleCode,
  finishGoogleSignIn,
  GoogleAuthError,
  googleChallenge,
  googleIOSConfig,
  readAccountSecurity,
} from "@/features/auth/service/google";
import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { RateLimitError } from "@/features/auth/service/security";
import { SuspendedAccount } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/utils/crypto";
import { issue } from "./auth";
import {
  googleExchangeRequest,
  googleOptions,
  googleStartRequest,
  googleStartResponse,
} from "./contracts";
import {
  ApiError,
  deviceSession,
  endpoint,
  json,
  readJsonBody,
  requireAnonymous,
} from "./http";

function configured() {
  const config = googleIOSConfig();
  if (!config) throw new ApiError(404, "not_found");
  return config;
}

export const options = endpoint(async (request) => {
  const { clientId } = configured();
  const auth = request.headers.has("authorization")
    ? await deviceSession(request)
    : null;
  if (auth && !auth.user.emailVerified)
    throw new ApiError(403, "verification_required");
  const account = auth ? await readAccountSecurity(auth.user.id) : null;
  return json(googleOptions.parse({ clientId, account }));
});

export const start = endpoint(async (request) => {
  configured();
  const input = await readJsonBody(request, googleStartRequest);
  await limitSourceRequest("google-start", 30);
  let sessionId: string | undefined;
  if (input.intent === "sign-in") await requireAnonymous(request);
  else {
    const { session, user } = await deviceSession(request);
    if (!user.emailVerified) throw new ApiError(403, "verification_required");
    const security = await readAccountSecurity(user.id);
    if (
      input.intent === "connect"
        ? security.googleConnected || !security.hasPassword
        : !security.googleConnected || security.hasPassword
    )
      throw new ApiError(409, "unavailable");
    sessionId = session.id;
  }
  try {
    const flow = await createGoogleRequest({
      ...input,
      sessionId,
      channel: "MOBILE",
    });
    return json(googleStartResponse.parse(flow), 201);
  } catch (error) {
    if (error instanceof RateLimitError) throw error;
    if (error instanceof GoogleAuthError)
      throw new ApiError(
        400,
        error.code === "incorrect-password"
          ? "incorrect_password"
          : "google_failed",
      );
    throw error;
  }
});

export const exchange = endpoint(async (request) => {
  configured();
  const { state, verifier, code } = await readJsonBody(
    request,
    googleExchangeRequest,
  );
  await limitSourceRequest("google-callback", 60);
  const current = request.headers.has("authorization")
    ? await deviceSession(request)
    : null;
  // A matching verifier and the original session must win a single atomic
  // claim. A browser cookie or a different device session cannot claim it.
  const flow = await prisma.googleAuthRequest
    .delete({
      where: {
        stateHash: hashToken(state),
        channel: "MOBILE",
        codeVerifier: googleChallenge(verifier),
        sessionId: current?.session.id ?? null,
        expiresAt: { gt: new Date() },
      },
    })
    .catch((error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "P2025")
        throw new ApiError(400, "google_failed");
      throw error;
    });
  const identity = await exchangeGoogleCode(
    code,
    verifier,
    flow.nonce,
    "MOBILE",
  ).catch(() => {
    throw new ApiError(400, "google_failed");
  });
  try {
    const result = await finishGoogleSignIn(
      identity,
      flow,
      current?.session.id,
      "MOBILE",
    );
    if (!result.user.emailVerified)
      await requestVerificationEmail(result.user).catch(() => false);
    return issue(result.token);
  } catch (error) {
    if (error instanceof SuspendedAccount)
      throw new ApiError(409, "google_failed");
    if (error instanceof GoogleAuthError)
      throw new ApiError(
        409,
        error.code === "link-required"
          ? "google_link_required"
          : "google_failed",
      );
    throw error;
  }
});
