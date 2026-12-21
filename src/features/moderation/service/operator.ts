import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
export async function operator(
  tx: Prisma.TransactionClient,
  sessionId: string,
) {
  const userId = process.env.WISHLIST_MODERATOR_ID;
  if (!userId || !sessionId) return null;
  const session = await tx.session.findFirst({
    where: {
      id: sessionId,
      channel: "WEB",
      expiresAt: { gt: new Date() },
      userId,
      user: { emailVerified: true, suspendedByReport: null },
    },
    select: { userId: true },
  });
  return session?.userId ?? null;
}

export async function canModerate(sessionId: string) {
  return Boolean(await operator(prisma, sessionId));
}

export async function lockOperator(
  tx: Prisma.TransactionClient,
  sessionId: string,
) {
  // Match ownership transfers and deletion. Only decisions take this lock.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(8108, 1)::text`;
  return operator(tx, sessionId);
}

export async function suspendSignIn(
  tx: Prisma.TransactionClient,
  userId: string,
  reportId: string,
  now: Date,
) {
  await tx.user.update({
    where: { id: userId, AND: { suspendedByReport: null } },
    data: { suspendedByReport: reportId },
  });
  await tx.session.deleteMany({ where: { userId } });
  await tx.invitation.updateMany({
    where: {
      inviterId: userId,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: { revokedAt: now },
  });
  await tx.reservationParticipant.updateMany({
    where: { inviterId: userId, status: "PENDING" },
    data: { status: "REVOKED" },
  });
}
