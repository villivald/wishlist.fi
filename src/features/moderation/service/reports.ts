import { limitSourceRequest } from "@/features/auth/service/request-limit";
import {
  consumeRateLimit,
  lockUser,
  RateLimitError,
} from "@/features/auth/service/security";
import { visibleOwners } from "@/features/discovery/service/access";
import { visibleGroupInvitations } from "@/features/reservation/service/groups";
import { visibleInvitation } from "@/features/sharing/service/invitations";
import { readableWishes } from "@/features/wish/service/access";
import { readableLists } from "@/features/wishlist/service/access";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { profileReference } from "../profile-reference";
import { reportInput, type ReportTarget } from "../report";
import { readSubject } from "./subject";

async function resolveTarget(
  tx: Prisma.TransactionClient,
  userId: string,
  { kind, targetId: id }: ReportTarget,
) {
  const select = { id: true };
  switch (kind) {
    case "profile": {
      const username = id.slice(0, id.lastIndexOf("_"));
      const person = await tx.user.findFirst({
        where: { username, ...visibleOwners(userId) },
        select,
      });
      return person &&
        person.id !== userId &&
        profileReference(person.id, username) === id
        ? person
        : null;
    }
    case "list":
      return tx.wishlist.findFirst({
        where: { id, ...readableLists(userId) },
        select,
      });
    case "wish":
      return tx.wish.findFirst({
        where: { id, ...readableWishes(userId, true) },
        select,
      });
    case "image":
      return tx.media.findFirst({
        where: {
          id,
          state: "READY",
          OR: [
            { user: { ...visibleOwners(userId), id: { not: userId } } },
            { wishlist: readableLists(userId) },
            { wish: readableWishes(userId, true) },
          ],
        },
        select,
      });
    case "invitation":
      return (await visibleInvitation(tx, id, userId))?.invitation;
    case "groupInvitation":
      return tx.reservationParticipant.findFirst({
        where: { id, ...(await visibleGroupInvitations(tx, userId)) },
        select,
      });
  }
}

export async function submitReport(
  userId: string,
  sessionId: string,
  input: unknown,
) {
  const parsed = reportInput.safeParse(input);
  if (!parsed.success) return "invalid";
  const { kind, reason, note } = parsed.data;
  try {
    await limitSourceRequest("content-report");
    return await prisma.$transaction(async (tx) => {
      // Serialize concurrent submissions from this account, including cross-client retries.
      await lockUser(tx, userId);
      const session = await tx.session.findFirst({
        where: {
          id: sessionId,
          userId,
          expiresAt: { gt: new Date() },
          user: { emailVerified: true },
        },
        select: { id: true },
      });
      if (!session) return "expired";
      const target = await resolveTarget(tx, userId, parsed.data);
      if (!target) return "unavailable";
      const subject = await readSubject(tx, { kind, targetId: target.id });
      if (
        !subject ||
        (await resolveTarget(tx, userId, parsed.data))?.id !== target.id
      )
        return "unavailable";
      const data = {
        targetVersion: subject.version,
        urgent: reason === "harassment" || reason === "unsafe",
        reporterId: userId,
        kind,
        targetId: target.id,
        reason,
        note,
      };
      const existing = await tx.contentReport.findFirst({
        where: { ...data, resolvedAt: null },
        select: { id: true },
      });
      if (!existing) {
        await consumeRateLimit("content-report", userId, 10, 3600000, tx);
        await tx.contentReport.create({ data, select: { id: true } });
      }
      return "sent";
    });
  } catch (error) {
    if (error instanceof RateLimitError) return "limited";
    throw error;
  }
}
