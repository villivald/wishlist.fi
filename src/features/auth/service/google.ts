import { createRemoteJWKSet, jwtVerify } from "jose";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { queueAccountEmail } from "@/features/notifications/service/queue";
import { verifyPasswordHash } from "@/features/password/utils/hash-and-verify";
import type { Prisma, SessionChannel } from "@/generated/prisma/client";
import { localizedPath, resolveLocale } from "@/i18n/config";
import {
  backgroundEvents,
  publishBackgroundEvents,
} from "@/lib/background-events";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { accountDeletePath, accountProfilePath, listsPath } from "@/paths";
import { generateRandomToken, hashToken } from "@/utils/crypto";
import { safeReturnTo } from "../utils/return-to";
import { consumeRateLimit, lockUser } from "./security";

export const GOOGLE_FLOW_COOKIE = "wishlist-google-state";
export const GOOGLE_FLOW_SECONDS = 600;
export const GOOGLE_REAUTH_MS = 5 * 60 * 1000;
export const hasRecentGoogleConfirmation = (confirmedAt: Date | null) =>
  !!confirmedAt && confirmedAt.getTime() > Date.now() - GOOGLE_REAUTH_MS;
export type GoogleIntent = "sign-in" | "connect" | "delete";
export class GoogleAuthError extends Error {
  constructor(
    public readonly code:
      "failed" | "link-required" | "incorrect-password" = "failed",
  ) {
    super("Google authentication failed");
  }
}

export const googleConfig = () => {
  const {
    GOOGLE_AUTH_ENABLED,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    APP_URL,
  } = process.env;
  if (
    GOOGLE_AUTH_ENABLED !== "1" ||
    !GOOGLE_CLIENT_ID ||
    !GOOGLE_CLIENT_SECRET ||
    !APP_URL
  )
    return null;
  try {
    const url = new URL(APP_URL);
    if (
      url.username ||
      url.password ||
      (url.protocol !== "https:" &&
        !(
          url.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(url.hostname)
        ))
    )
      return null;
    return {
      clientId: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      origin: url.origin,
      redirectUri: `${url.origin}/api/auth/google/callback`,
    };
  } catch {
    return null;
  }
};

export function googleIOSConfig() {
  const clientId = process.env.GOOGLE_IOS_CLIENT_ID;
  if (
    !clientId ||
    !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)
  )
    return null;
  return {
    clientId,
    redirectUri: `${clientId.split(".").reverse().join(".")}:/oauthredirect`,
  };
}

const provider = (channel: SessionChannel) =>
  channel === "MOBILE" ? googleIOSConfig() : googleConfig();

export const googleChallenge = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");

const googleKeys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
  { timeoutDuration: 5000 },
);
const identitySchema = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().trim().toLowerCase().email().max(254),
  email_verified: z.boolean(),
  hd: z.string().min(1).optional(),
});
export type GoogleIdentity = {
  subject: string;
  email: string;
  emailVerified: boolean;
};

export const verifyGoogleToken = async (
  idToken: string,
  nonce: string,
  channel: SessionChannel = "WEB",
) => {
  const config = provider(channel);
  if (!config) throw new GoogleAuthError();
  const { payload } = await jwtVerify(idToken, googleKeys, {
    algorithms: ["RS256"],
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: config.clientId,
    requiredClaims: ["sub", "email", "email_verified", "nonce", "iat", "exp"],
    maxTokenAge: "10m",
    clockTolerance: 30,
  });
  if (
    payload.nonce !== nonce ||
    (payload.azp !== undefined && payload.azp !== config.clientId) ||
    (Array.isArray(payload.aud) &&
      payload.aud.length > 1 &&
      payload.azp !== config.clientId)
  )
    throw new GoogleAuthError();
  const identity = identitySchema.parse(payload);
  return {
    subject: identity.sub,
    email: identity.email,
    // Google is not authoritative for an external mailbox merely verified in the past.
    emailVerified:
      identity.email_verified &&
      (identity.email.endsWith("@gmail.com") || !!identity.hd),
  } satisfies GoogleIdentity;
};

export const exchangeGoogleCode = async (
  code: string,
  codeVerifier: string,
  nonce: string,
  channel: SessionChannel = "WEB",
) => {
  const config = provider(channel);
  if (!config) throw new GoogleAuthError();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      code_verifier: codeVerifier,
      client_id: config.clientId,
      ...("clientSecret" in config && typeof config.clientSecret === "string"
        ? { client_secret: config.clientSecret }
        : {}),
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new GoogleAuthError();
  const tokens = z
    .object({ id_token: z.string().min(1).max(16_384) })
    .parse(await response.json());
  return verifyGoogleToken(tokens.id_token, nonce, channel);
};

export const createGoogleRequest = async ({
  locale,
  returnTo,
  intent,
  sessionId,
  password,
  channel = "WEB",
}: {
  channel?: SessionChannel;
  locale: string;
  returnTo?: unknown;
  intent: GoogleIntent;
  sessionId?: string;
  password?: FormDataEntryValue | null;
}) => {
  const config = provider(channel);
  if (!config || (intent !== "sign-in" && !sessionId))
    throw new GoogleAuthError();
  let passwordConfirmedAt: Date | undefined;
  if (intent === "connect") {
    const session = await prisma.session.findFirst({
      where: { id: sessionId, channel, expiresAt: { gt: new Date() } },
      select: {
        user: { select: { id: true, emailVerified: true, passwordHash: true } },
      },
    });
    if (!session?.user.emailVerified || !session.user.passwordHash)
      throw new GoogleAuthError();
    await consumeRateLimit(
      "google-connect-password",
      session.user.id,
      5,
      15 * 60_000,
    );
    if (
      typeof password !== "string" ||
      !password ||
      password.length > 128 ||
      !(await verifyPasswordHash(session.user.passwordHash, password))
    )
      throw new GoogleAuthError("incorrect-password");
    passwordConfirmedAt = new Date();
  }
  const state = generateRandomToken();
  const codeVerifier = randomBytes(32).toString("base64url");
  const nonce = generateRandomToken();
  const destination =
    intent === "connect"
      ? accountProfilePath
      : intent === "delete"
        ? accountDeletePath
        : safeReturnTo(returnTo);
  await prisma.googleAuthRequest.create({
    data: {
      stateHash: hashToken(state),
      channel,
      codeVerifier:
        channel === "MOBILE" ? googleChallenge(codeVerifier) : codeVerifier,
      nonce,
      locale: resolveLocale(locale),
      returnTo: destination,
      intent,
      sessionId: sessionId ?? null,
      passwordConfirmedAt,
      expiresAt: new Date(Date.now() + GOOGLE_FLOW_SECONDS * 1000),
    },
  });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email",
    state,
    nonce,
    code_challenge: googleChallenge(codeVerifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return {
    state,
    url: url.toString(),
    ...(channel === "MOBILE" ? { verifier: codeVerifier } : {}),
  };
};

export const consumeGoogleRequest = async (
  state: string,
  cookie: string | undefined,
) => {
  if (!/^[a-zA-Z0-9_-]{32,128}$/.test(state) || state !== cookie)
    throw new GoogleAuthError();
  return prisma.$transaction(async (tx) => {
    const flow = await tx.googleAuthRequest.findUnique({
      where: { stateHash: hashToken(state), channel: "WEB" },
    });
    if (!flow) throw new GoogleAuthError();
    const consumed = await tx.googleAuthRequest.deleteMany({
      where: { stateHash: flow.stateHash, expiresAt: { gt: new Date() } },
    });
    if (consumed.count !== 1) throw new GoogleAuthError();
    return flow;
  });
};

export const readAccountSecurity = async (userId: string) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      passwordHash: true,
      identities: {
        where: { provider: "google", pendingVerification: false },
        select: { subject: true },
      },
    },
  });
  return {
    hasPassword: user.passwordHash !== null,
    googleConnected: user.identities.length > 0,
  };
};

const availableGoogleUsername = async (
  tx: Prisma.TransactionClient,
  locale: string,
) => {
  for (let attempt = 0; attempt < 10; attempt++) {
    const username = `${resolveLocale(locale) === "fi" ? "toive" : "wish"}-${randomInt(100_000, 1_000_000)}`;
    if (!(await tx.user.count({ where: { username } }))) return username;
  }
  throw new GoogleAuthError();
};

export const finishGoogleSignIn = async (
  identity: GoogleIdentity,
  flow: {
    intent: string;
    locale: string;
    sessionId: string | null;
    passwordConfirmedAt?: Date | null;
  },
  currentSessionId?: string,
  channel: SessionChannel = "WEB",
) => {
  const token = generateRandomToken();
  const result = await prisma.$transaction(async (tx) => {
    // Serializes identity creation/linking across callbacks, including duplicate emails.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(8109, 1)::text`;
    const linked = await tx.authIdentity.findUnique({
      where: {
        provider_subject: { provider: "google", subject: identity.subject },
      },
      include: { user: true },
    });
    let user = linked?.user;
    if (flow.intent !== "sign-in") {
      if (!flow.sessionId || flow.sessionId !== currentSessionId)
        throw new GoogleAuthError();
      const existing = await tx.session.findUnique({
        where: { id: flow.sessionId, channel },
        select: { userId: true },
      });
      if (!existing || (linked && linked.userId !== existing.userId))
        throw new GoogleAuthError();
      await lockUser(tx, existing.userId);
      // A password change or reset revokes the session that authorized linking.
      const current = await tx.session.findFirst({
        where: {
          id: flow.sessionId,
          channel,
          expiresAt: { gt: new Date() },
          user: { emailVerified: true },
        },
        include: { user: true },
      });
      if (!current) throw new GoogleAuthError();
      user = current.user;
      if (flow.intent === "delete") {
        if (!linked || linked.pendingVerification) throw new GoogleAuthError();
      } else {
        if (
          flow.intent !== "connect" ||
          !user.passwordHash ||
          !hasRecentGoogleConfirmation(flow.passwordConfirmedAt ?? null)
        )
          throw new GoogleAuthError();
        // Another device can finish linking while the chooser is open.
        if (
          linked ||
          (await tx.authIdentity.count({
            where: { userId: user.id, provider: "google" },
          }))
        )
          throw new GoogleAuthError();
        await tx.authIdentity.create({
          data: {
            provider: "google",
            subject: identity.subject,
            userId: user.id,
          },
        });
      }
    } else if (linked) {
      await lockUser(tx, linked.userId);
      // Password recovery can revoke a pending identity while this callback
      // waits for the account lock.
      const current = await tx.authIdentity.findUnique({
        where: {
          provider_subject: { provider: "google", subject: identity.subject },
        },
        include: { user: true },
      });
      if (!current || current.userId !== linked.userId)
        throw new GoogleAuthError();
      user = current.user;
      if (
        current.pendingVerification &&
        (user.emailVerified ||
          user.passwordHash ||
          user.email !== identity.email)
      )
        throw new GoogleAuthError();
    } else {
      if (
        await tx.user.findUnique({
          where: { email: identity.email },
          select: { id: true },
        })
      )
        throw new GoogleAuthError("link-required");
      user = await tx.user.create({
        data: {
          username: await availableGoogleUsername(tx, flow.locale),
          email: identity.email,
          emailVerified: identity.emailVerified,
          locale: resolveLocale(flow.locale),
        },
      });
      if (user.emailVerified)
        await queueAccountEmail(tx, user, { key: `welcome/${user.id}` });
    }
    const session = await createSession(token, user.id, tx, channel);
    if (flow.intent === "sign-in" && !linked) {
      await tx.authIdentity.create({
        data: {
          provider: "google",
          subject: identity.subject,
          userId: user.id,
          pendingVerification: !user.emailVerified,
          pendingSessionId: user.emailVerified ? null : session.id,
        },
      });
    } else if (flow.intent === "sign-in" && !user.emailVerified) {
      const updated = await tx.authIdentity.updateMany({
        where: {
          provider: "google",
          subject: identity.subject,
          userId: user.id,
          pendingVerification: true,
        },
        data: { pendingSessionId: session.id },
      });
      if (!updated.count) throw new GoogleAuthError();
      await tx.session.deleteMany({
        where: { userId: user.id, id: { not: session.id } },
      });
    }
    if (flow.intent === "delete")
      await tx.session.update({
        where: { id: session.id },
        data: { googleReauthenticatedAt: new Date() },
      });
    if (flow.sessionId) {
      const replaced = await tx.session.deleteMany({
        where: {
          id: flow.sessionId,
          channel,
          userId: user.id,
          expiresAt: { gt: new Date() },
        },
      });
      if (replaced.count !== 1) throw new GoogleAuthError();
    }
    return {
      user,
      session,
      createdAccount: flow.intent === "sign-in" && !linked,
    };
  });
  // Existing queue deduplication prevents repeat welcome messages on later sign-ins.
  if (result.user.emailVerified) {
    const email = await prisma.accountEmail.findUnique({
      where: { key: `welcome/${result.user.id}` },
      select: { id: true, sentAt: true },
    });
    if (email && !email.sentAt)
      await publishBackgroundEvents(backgroundEvents.accountEmail, [email.id]);
  }
  return { ...result, token };
};

export const googleDestination = (
  locale: string,
  returnTo: string = listsPath,
) => localizedPath(safeReturnTo(returnTo), locale);
