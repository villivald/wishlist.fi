import {
  authenticate,
  changePassword,
  IncorrectPassword,
  register,
  verifyEmail,
} from "@/features/auth/service/accounts";
import {
  type AccountChallenge,
  verifyAccountChallenge,
} from "@/features/auth/service/bot-protection";
import {
  requestAccountPasswordSetup,
  requestPasswordRecovery,
  requestVerificationEmail,
} from "@/features/auth/service/email-requests";
import { readAccountSecurity } from "@/features/auth/service/google";
import {
  limitAccountEmailSource,
  limitAuthRequest,
} from "@/features/auth/service/request-limit";
import { AuthError } from "@/features/auth/service/security";
import { Prisma } from "@/generated/prisma/client";
import { invalidateSession, validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { acceptsDeviceUser, mobileAccess } from "./access";
import {
  emailLanguageRequest,
  passwordChangeRequest,
  passwordOptions,
  passwordSetupRequest,
  recoveryRequest,
  registrationRequest,
  resendRequest,
  signInRequest,
  signInResponse,
  verificationRequest,
} from "./contracts";
import {
  ApiError,
  deviceSession,
  done,
  endpoint,
  json,
  ownerEndpoint,
  readJsonBody,
  requireAnonymous,
  signInEndpoint,
} from "./http";
import { presentSession } from "./presenters";

export const issue = async (token: string) => {
  const current = presentSession(await validateSession(token, "MOBILE"));
  if (!current || !acceptsDeviceUser(current.user))
    throw new ApiError(401, "session_required");
  return json(signInResponse.parse({ ...current, token }), 201);
};

export const signIn = signInEndpoint(async (request) => {
  const input = await readJsonBody(request, signInRequest);
  await limitAuthRequest("sign-in", input.email);
  try {
    const { token } = await authenticate(input.email, input.password, "MOBILE");
    return issue(token);
  } catch (error) {
    if (error instanceof AuthError)
      throw new ApiError(401, "invalid_credentials");
    throw error;
  }
});

export const currentSession = ownerEndpoint(async (device) =>
  json(presentSession(device)),
);
// Only an explicit account preference changes the language of future mail.
export const saveEmailLanguage = endpoint(async (request) => {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const { locale } = await readJsonBody(request, emailLanguageRequest, 256);
  await limitAuthRequest("email-language", user.id, 30);
  const updated = await prisma.user.updateMany({
    where: {
      id: user.id,
      emailVerified: true,
      sessions: {
        some: {
          id: session.id,
          channel: "MOBILE",
          expiresAt: { gt: new Date() },
        },
      },
    },
    data: { locale },
  });
  if (updated.count !== 1) throw new ApiError(401, "session_required");
  return done();
});

export const signOut = ownerEndpoint(async ({ session }) => {
  await invalidateSession(session.id, "MOBILE");
  return done();
});

async function checkChallenge(token: string, action: AccountChallenge) {
  const form = new FormData();
  form.set("cf-turnstile-response", token);
  try {
    const phoneHost =
      mobileAccess().mode === "test"
        ? process.env.WISHLIST_TEST_CHALLENGE_HOST
        : undefined;
    await verifyAccountChallenge(form, action, phoneHost || undefined);
  } catch (error) {
    if (error instanceof AuthError) throw new ApiError(403, "challenge_failed");
    throw error;
  }
  await limitAccountEmailSource(action === "sign_up");
}

export const signUp = endpoint(async (request) => {
  await requireAnonymous(request);
  const input = await readJsonBody(request, registrationRequest);
  await checkChallenge(input.challenge, "sign_up");
  await limitAuthRequest("sign-up", input.email, 5);
  try {
    const { user, token } = await register(input, "MOBILE");
    // A mail outage must leave the new account able to request another code.
    await requestVerificationEmail(user).catch(() => false);
    return issue(token);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ApiError(409, "registration_failed");
    throw error;
  }
});

export const verify = endpoint(async (request) => {
  const { user, session } = await deviceSession(request);
  if (user.emailVerified) throw new ApiError(409, "unavailable");
  await limitAuthRequest("verification", user.id);
  const { code } = await readJsonBody(request, verificationRequest);
  try {
    const { token } = await verifyEmail(
      user.id,
      user.email,
      code,
      session.id,
      "MOBILE",
    );
    return issue(token);
  } catch (error) {
    if (error instanceof AuthError) {
      await deviceSession(request);
      throw new ApiError(400, "invalid_code");
    }
    throw error;
  }
});

export const resend = endpoint(async (request) => {
  const { user } = await deviceSession(request);
  const { challenge } = await readJsonBody(request, resendRequest);
  if (user.emailVerified) throw new ApiError(409, "unavailable");
  await checkChallenge(challenge, "verification_resend");
  await limitAuthRequest("verification-resend", user.id, 3, 60000);
  await requestVerificationEmail(user, "throw");
  return done();
});

async function passwordAction(userId: string) {
  const account = await readAccountSecurity(userId);
  if (account.hasPassword) return "change";
  if (
    account.googleConnected ||
    (await prisma.authIdentity.count({
      where: { userId, provider: "apple", pendingVerification: false },
    }))
  )
    return "setup";
  return "none";
}

export const passwordStatus = endpoint(async (request) => {
  const { user } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  return json(passwordOptions.parse({ action: await passwordAction(user.id) }));
});

export const replacePassword = endpoint(async (request) => {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const input = await readJsonBody(request, passwordChangeRequest);
  await limitAuthRequest("password-change", user.id, 5);
  try {
    const { token } = await changePassword(
      user.id,
      input.currentPassword,
      input.password,
      {
        mobileSessionId: session.id,
      },
    );
    return issue(token);
  } catch (error) {
    if (error instanceof IncorrectPassword)
      throw new ApiError(400, "incorrect_password");
    if (error instanceof AuthError) throw new ApiError(401, "session_required");
    throw error;
  }
});

export const passwordSetup = endpoint(async (request) => {
  const { user } = await deviceSession(request);
  await readJsonBody(request, passwordSetupRequest);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  if ((await passwordAction(user.id)) !== "setup")
    throw new ApiError(409, "unavailable");
  await requestAccountPasswordSetup(user, "throw");
  return done();
});

export const recover = endpoint(async (request) => {
  await requireAnonymous(request);
  const { email, challenge } = await readJsonBody(request, recoveryRequest);
  await checkChallenge(challenge, "password_recovery");
  await limitAuthRequest("recovery", email, 3);
  // Keep the response identical for missing users, cooldowns and delivery failures.
  await requestPasswordRecovery(email).catch(() => undefined);
  return done();
});
