import { AuthError } from "@/features/auth/service/security";
import type { Prisma, SessionChannel } from "@/generated/prisma/client";
import { hashToken } from "@/utils/crypto";
import { prisma } from "./prisma";

// Fixed lifetime keeps database and browser expiry aligned without writes during rendering.
export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

export class SuspendedAccount extends AuthError {}

export const createSession = async (
  token: string,
  userId: string,
  db: Prisma.TransactionClient = prisma,
  channel: SessionChannel = "WEB",
) => {
  // All sign-in methods pass here under the account lock or in a new account transaction.
  const account = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { suspendedByReport: true },
  });
  if (account.suspendedByReport)
    throw new SuspendedAccount("Please sign in again");
  return db.session.create({
    data: {
      channel,
      id: hashToken(token),
      userId,
      expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
    },
  });
};

export const validateSession = async (
  token: string,
  channel: SessionChannel = "WEB",
) => {
  const result = await prisma.session.findUnique({
    where: { id: hashToken(token), channel, user: { suspendedByReport: null } },
    include: {
      user: {
        select: {
          id: true,
          username: true,
          email: true,
          emailVerified: true,
          locale: true,
        },
      },
    },
  });
  if (!result) {
    return { user: null, session: null };
  }
  if (result.expiresAt.getTime() <= Date.now()) {
    await prisma.session.deleteMany({ where: { id: result.id } });
    return { user: null, session: null };
  }
  const { user, ...session } = result;
  return { user, session };
};

export const invalidateSession = async (
  id: string,
  channel: SessionChannel = "WEB",
) => prisma.session.deleteMany({ where: { id, channel } });
