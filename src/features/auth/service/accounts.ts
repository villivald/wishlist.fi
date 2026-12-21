import { checkText } from "@/features/moderation/service/posting";
import { queueAccountEmail } from "@/features/notifications/service/queue";
import {
  hashPassword,
  verifyPasswordHash,
} from "@/features/password/utils/hash-and-verify";
import type { SessionChannel } from "@/generated/prisma/client";
import {
  backgroundEvents,
  publishBackgroundEvents,
} from "@/lib/background-events";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { acceptsDeviceUser } from "@/mobile-api/v1/access";
import { generateRandomToken, hashToken } from "@/utils/crypto";
import { AuthError, lockUser } from "./security";

export const authenticate = async (
  email: string,
  password: string,
  channel: SessionChannel = "WEB",
) => {
  const user = await prisma.user.findUnique({ where: { email } });

  // Perform password work for unknown accounts too.
  if (!user) {
    await hashPassword(password);
    throw new AuthError("Incorrect email or password");
  }

  if (!(await verifyPasswordHash(user.passwordHash, password))) {
    throw new AuthError("Incorrect email or password");
  }

  const token = generateRandomToken();

  return prisma.$transaction(async (tx) => {
    await lockUser(tx, user.id);

    const current = await tx.user.findUnique({ where: { id: user.id } });
    if (
      !current ||
      current.passwordHash !== user.passwordHash ||
      (channel === "MOBILE" && !acceptsDeviceUser(current))
    ) {
      throw new AuthError("Please sign in again");
    }

    return {
      user: current,
      token,
      session: await createSession(token, user.id, tx, channel),
    };
  });
};

export const register = async (
  input: {
    username: string;
    email: string;
    password: string;
    locale?: "en" | "fi";
  },
  channel: SessionChannel = "WEB",
) => {
  checkText(input.username);
  const passwordHash = await hashPassword(input.password);
  const token = generateRandomToken();

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        username: input.username,
        email: input.email,
        passwordHash,
        locale: input.locale ?? "en",
      },
    });
    const session = await createSession(token, user.id, tx, channel);

    return { user, token, session };
  });
};

export const verifyEmail = async (
  userId: string,
  email: string,
  code: string,
  sessionId: string,
  channel: SessionChannel = "WEB",
) => {
  const token = generateRandomToken();
  let emailId: string | undefined;

  const session = await prisma.$transaction(async (tx) => {
    await lockUser(tx, userId);

    const user = await tx.user.findUnique({ where: { id: userId } });
    if (
      !user ||
      user.email !== email ||
      !(await tx.session.count({
        where: {
          id: sessionId,
          userId,
          channel,
          expiresAt: { gt: new Date() },
        },
      }))
    ) {
      throw new AuthError("Please sign in again");
    }

    const consumed = await tx.emailVerificationToken.deleteMany({
      where: {
        userId,
        email,
        codeHash: hashToken(code),
        expiresAt: { gt: new Date() },
      },
    });
    if (consumed.count !== 1) {
      throw new AuthError(
        "This code is invalid or expired. Request a new code and try again.",
      );
    }

    await tx.user.update({
      where: { id: userId },
      data: { emailVerified: true },
    });
    if (!user.emailVerified) {
      emailId = await queueAccountEmail(tx, user, {
        key: `welcome/${user.id}`,
      });
    }
    await tx.authIdentity.updateMany({
      where: {
        provider: "google",
        userId,
        pendingVerification: true,
        pendingSessionId: sessionId,
      },
      data: { pendingVerification: false, pendingSessionId: null },
    });
    await tx.authIdentity.deleteMany({
      where: { userId, pendingVerification: true },
    });
    await tx.session.deleteMany({ where: { userId } });

    return createSession(token, userId, tx, channel);
  });

  await publishBackgroundEvents(backgroundEvents.accountEmail, [emailId]);
  return { token, session };
};

export const resetPassword = async (rawToken: string, password: string) => {
  const tokenHash = hashToken(rawToken);
  const token = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  });
  if (!token || token.expiresAt.getTime() <= Date.now()) {
    throw new AuthError(
      "This reset link is invalid or expired. Request a new link.",
    );
  }

  const passwordHash = await hashPassword(password);

  await prisma.$transaction(async (tx) => {
    await lockUser(tx, token.userId);

    const consumed = await tx.passwordResetToken.deleteMany({
      where: { tokenHash, expiresAt: { gt: new Date() } },
    });
    if (consumed.count !== 1) {
      throw new AuthError(
        "This reset link is invalid or expired. Request a new link.",
      );
    }

    await tx.user.update({
      where: { id: token.userId },
      data: { passwordHash },
    });
    await tx.emailVerificationToken.deleteMany({
      where: { userId: token.userId },
    });
    await tx.authIdentity.deleteMany({
      where: { userId: token.userId, pendingVerification: true },
    });
    await tx.session.deleteMany({ where: { userId: token.userId } });
  });
};

export class IncorrectPassword extends AuthError {}

export const changePassword = async (
  userId: string,
  currentPassword: string,
  password: string,
  device?: { mobileSessionId: string },
) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPasswordHash(user.passwordHash, currentPassword))) {
    throw new IncorrectPassword("Incorrect current password");
  }

  const passwordHash = await hashPassword(password);
  const token = generateRandomToken();

  const session = await prisma.$transaction(async (tx) => {
    await lockUser(tx, userId);

    const current = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (current.passwordHash !== user.passwordHash) {
      throw new AuthError("Your password changed. Please sign in again.");
    }
    if (device) {
      // Claim the initiating session in the same transaction as the change.
      // Sign-out, expiry or a competing change must prevent replacement.
      const claimed = await tx.session.deleteMany({
        where: {
          id: device.mobileSessionId,
          userId,
          channel: "MOBILE",
          expiresAt: { gt: new Date() },
        },
      });
      if (!current.emailVerified || claimed.count !== 1)
        throw new AuthError("Please sign in again");
    }

    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.session.deleteMany({ where: { userId } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });

    return createSession(token, userId, tx, device ? "MOBILE" : "WEB");
  });

  return { token, session };
};
