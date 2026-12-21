import { limitSourceRequest } from "@/features/auth/service/request-limit";
import {
  consumeRateLimit,
  lockUser,
  RateLimitError,
} from "@/features/auth/service/security";
import { publicOwners } from "@/features/discovery/service/access";
import { participantReservation } from "@/features/reservation/service/access";
import { visibleGroupInvitations } from "@/features/reservation/service/groups";
import { visibleInvitation } from "@/features/sharing/service/invitations";
import {
  commitmentLists,
  manageableLists,
} from "@/features/wishlist/service/access";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/utils/crypto";
import { blockChange, type BlockedPage, type BlockTarget } from "../blocks";
import { profileReference } from "../profile-reference";
import { revokeContact } from "./contact";

const identity = { id: true, email: true, username: true };

async function resolvePerson(
  tx: Prisma.TransactionClient,
  userId: string,
  { kind, targetId, username }: BlockTarget,
) {
  switch (kind) {
    case "profile": {
      const person = await tx.user.findFirst({
        where: { username, ...publicOwners },
        select: identity,
      });
      return person && profileReference(person.id, username) === targetId
        ? person
        : null;
    }
    case "invitation": {
      const visible = await visibleInvitation(tx, targetId, userId);
      if (!visible) return null;
      return tx.user.findUnique({
        where: { id: visible.invitation.inviterId },
        select: identity,
      });
    }
    case "groupInvitation": {
      const invitation = await tx.reservationParticipant.findFirst({
        where: { id: targetId, ...(await visibleGroupInvitations(tx, userId)) },
        select: { inviter: { select: identity } },
      });
      return invitation?.inviter;
    }
    case "membership": {
      const member = await tx.membership.findFirst({
        where: { id: targetId, wishlist: manageableLists(userId) },
        select: { user: { select: identity } },
      });
      return member?.user;
    }
    case "participant": {
      const group = {
        groupEnabled: true,
        ...participantReservation(userId),
        wish: {
          hidden: false,
          fulfilledAt: null,
          wishlist: {
            ...commitmentLists(userId),
            publication: "PUBLISHED" as const,
          },
        },
      };
      return tx.user.findFirst({
        where: {
          id: targetId,
          username,
          OR: [
            { reservations: { some: group } },
            {
              reservationParticipants: {
                some: { status: "ACCEPTED", reservation: group },
              },
            },
          ],
        },
        select: identity,
      });
    }
  }
}

const verified = (userId: string, sessionId: string) => ({
  id: userId,
  emailVerified: true,
  suspendedByReport: null,
  sessions: { some: { id: sessionId, expiresAt: { gt: new Date() } } },
});

export async function readBlocks(
  userId: string,
  sessionId: string,
  after?: string,
): Promise<BlockedPage | null> {
  if (after !== undefined && !wishlistIdSchema.safeParse(after).success)
    return null;
  const person = await prisma.user.findFirst({
    where: verified(userId, sessionId),
    select: {
      blocks: {
        where: after ? { id: { lt: after } } : {},
        orderBy: { id: "desc" },
        take: 21,
        select: { id: true, blocked: { select: { username: true } } },
      },
    },
  });
  if (!person) return null;
  return {
    accounts: person.blocks
      .slice(0, 20)
      .map(({ id, blocked }) => ({ id, username: blocked.username })),
    more: person.blocks.length > 20,
  };
}

export async function changeBlock(
  userId: string,
  sessionId: string,
  input: unknown,
) {
  const parsed = blockChange.safeParse(input);
  if (!parsed.success) return "invalid";
  const data = parsed.data;
  try {
    await limitSourceRequest("account-block");
    await consumeRateLimit("account-block", userId, 60, 3600000);
    return await prisma.$transaction(async (tx) => {
      // Exclusive counterpart of lockSharing and changeGroup. Whichever operation
      // wins determines whether there is an invitation to cancel or a member to keep.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(8108, 1)::text`;
      await lockUser(tx, userId);
      const actor = await tx.user.findFirst({
        where: verified(userId, sessionId),
        select: identity,
      });
      if (!actor) return "expired";
      if (data.action === "unblock") {
        // Scope deletion to the original row so an old retry cannot undo a later block.
        await tx.accountBlock.deleteMany({
          where: { id: data.id, blockerId: userId },
        });
        return "saved";
      }
      const sourceHash = hashToken(
        JSON.stringify([data.kind, data.targetId, data.username]),
      );
      // On retry the original invitation may already have been canceled by this block.
      if (
        await tx.accountBlock.findFirst({
          where: { blockerId: userId, sourceHash },
          select: { id: true },
        })
      )
        return "saved";
      const target = await resolvePerson(tx, userId, data);
      if (!target || target.id === userId || target.username !== data.username)
        return "unavailable";
      await lockUser(tx, target.id);
      const current = await resolvePerson(tx, userId, data);
      if (
        !current ||
        current.id !== target.id ||
        current.username !== data.username
      )
        return "unavailable";
      const pair = { blockerId: userId, blockedId: current.id };
      await tx.accountBlock.upsert({
        where: { blockerId_blockedId: pair },
        create: { ...pair, sourceHash },
        update: { sourceHash },
      });
      const now = new Date();
      await revokeContact(tx, userId, current, now);
      await revokeContact(tx, current.id, actor, now);
      return "saved";
    });
  } catch (error) {
    if (error instanceof RateLimitError) return "limited";
    throw error;
  }
}
