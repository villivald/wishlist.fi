import { queueAccountEmail } from "@/features/notifications/service/queue";
import { verifyPasswordHash } from "@/features/password/utils/hash-and-verify";
import { resolveLocale } from "@/i18n/config";
import {
  backgroundEvents,
  publishBackgroundEvents,
} from "@/lib/background-events";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { generateRandomToken, hashToken } from "@/utils/crypto";
import {
  AppleAuthError,
  type AppleIdentity,
  createAppleRequest,
  resolveAppleAccount,
} from "./apple";
import { consumeRateLimit, lockUser } from "./security";

export async function appleAction(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      passwordHash: true,
      identities: {
        where: { provider: "apple", pendingVerification: false },
        select: { provider: true },
      },
    },
  });
  if (user.identities.length)
    return user.passwordHash ? "connected" : "password-setup";
  return user.passwordHash ? "connect" : "none";
}

export async function startAppleRequest(
  locale: string,
  link?: { sessionId: string; password: string },
) {
  if (link) {
    const user = await prisma.user.findFirst({
      where: {
        emailVerified: true,
        sessions: {
          some: {
            id: link.sessionId,
            channel: "MOBILE",
            expiresAt: { gt: new Date() },
          },
        },
        identities: { none: { provider: "apple" } },
      },
      select: { id: true, passwordHash: true },
    });
    if (!user?.passwordHash) throw new AppleAuthError();
    await consumeRateLimit("apple-connect-password", user.id, 5, 15 * 60_000);
    if (!(await verifyPasswordHash(user.passwordHash, link.password)))
      return null;
  }
  const { state, nonce, expiresAt } = createAppleRequest();
  await prisma.appleAuthRequest.create({
    data: {
      stateHash: hashToken(state),
      nonce,
      expiresAt,
      locale,
      sessionId: link?.sessionId,
    },
  });
  return { state, nonce };
}

// One DELETE ... RETURNING across all server processes. An unrelated session
// cannot claim a pending link, even if it belongs to the same user.
export async function claimAppleRequest(
  state: string,
  sessionId: string | null,
) {
  const { nonce, expiresAt, locale } = await prisma.appleAuthRequest.delete({
    where: {
      stateHash: hashToken(state),
      sessionId,
      expiresAt: { gt: new Date() },
    },
    select: { nonce: true, expiresAt: true, locale: true },
  });
  return { state, nonce, expiresAt, locale, sessionId };
}

export async function finishAppleSignIn({
  identity,
  request,
  encryptedGrant,
}: {
  identity: AppleIdentity;
  request: Awaited<ReturnType<typeof claimAppleRequest>>;
  encryptedGrant: string;
}) {
  const token = generateRandomToken();
  const result = await prisma.$transaction(async (tx) => {
    // Use the same identity-creation lock as Google. An address match never signs a user in.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(8109, 1)::text`;
    const resolved = await resolveAppleAccount(tx, identity);
    let userId: string;
    let welcome: string | undefined;
    if (request.sessionId) {
      const session = await tx.session.findUnique({
        where: { id: request.sessionId },
        select: { userId: true },
      });
      if (!session || resolved.kind === "linked") throw new AppleAuthError();
      userId = session.userId;
      await lockUser(tx, userId);
      // Password changes revoke the authorizing session. Consume it only when
      // the identity, replacement session and encrypted grant can all commit.
      const now = new Date();
      if (request.expiresAt <= now) throw new AppleAuthError();
      const removed = await tx.session.deleteMany({
        where: {
          id: request.sessionId,
          userId,
          channel: "MOBILE",
          expiresAt: { gt: now },
          user: {
            emailVerified: true,
            passwordHash: { not: null },
            identities: { none: { provider: "apple" } },
          },
        },
      });
      if (!removed.count) throw new AppleAuthError();
      await tx.authIdentity.create({
        data: { provider: "apple", subject: identity.subject, userId },
      });
    } else if (resolved.kind === "linked") {
      userId = resolved.userId;
      await lockUser(tx, userId);
      const current = await tx.authIdentity.findFirst({
        where: {
          userId,
          provider: "apple",
          subject: identity.subject,
          pendingVerification: false,
          user: { emailVerified: true },
        },
        select: { userId: true },
      });
      if (!current) throw new AppleAuthError();
    } else {
      if (resolved.kind === "link-required") return null;
      if (!identity.email || resolved.kind !== "new")
        throw new AppleAuthError();
      const locale = resolveLocale(request.locale);
      const user = await tx.user.create({
        data: {
          username: `${locale === "fi" ? "toive" : "wish"}-${generateRandomToken().slice(0, 10)}`,
          email: identity.email,
          emailVerified: true,
          locale,
          identities: {
            create: { provider: "apple", subject: identity.subject },
          },
        },
      });
      userId = user.id;
      welcome = await queueAccountEmail(tx, user, {
        key: `welcome/${user.id}`,
      });
    }
    const grant = { ciphertext: encryptedGrant, keyVersion: 1 };
    await tx.appleGrant.upsert({
      where: { userId },
      create: { userId, ...grant },
      update: grant,
    });
    await createSession(token, userId, tx, "MOBILE");
    return { welcome };
  });
  if (!result) return null;
  if (result.welcome)
    await publishBackgroundEvents(backgroundEvents.accountEmail, [
      result.welcome,
    ]);
  return token;
}
