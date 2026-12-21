import { render } from "react-email";
import { emailUrl } from "@/emails/components/layout";
import GroupEmail from "@/emails/reservation/group";
import { AuthError, consumeRateLimit } from "@/features/auth/service/security";
import { visibleOwner } from "@/features/discovery/service/access";
import {
  contactableBy,
  contactStopped,
} from "@/features/moderation/service/contact";
import { commitmentLists } from "@/features/wishlist/service/access";
import type { GroupEmailKind, Prisma } from "@/generated/prisma/client";
import { createText } from "@/i18n/text";
import { emailSender } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { reservationGroupPath } from "@/paths";
import { eligibleGroupPeople } from "./access";

export async function queueGroupEmail(
  tx: Prisma.TransactionClient,
  input: {
    participantId: string;
    reservationId: string;
    recipientId: string;
    actorId: string;
    kind: GroupEmailKind;
  },
) {
  const key = `group/${input.kind}/${input.participantId}`;
  if (
    await tx.accountEmail.findUnique({ where: { key }, select: { id: true } })
  )
    return;
  const recipient = await tx.user.findUniqueOrThrow({
    where: { id: input.recipientId },
    select: { email: true, locale: true },
  });
  const actor = await tx.user.findUniqueOrThrow({
    where: { id: input.actorId },
    select: { name: true, username: true },
  });
  const t = createText(recipient.locale);
  const email = (
    <GroupEmail
      kind={input.kind}
      actorName={
        actor.name ? `${actor.name} (@${actor.username})` : `@${actor.username}`
      }
      locale={recipient.locale}
      url={emailUrl(
        reservationGroupPath(input.reservationId),
        recipient.locale,
      )}
    />
  );
  // Queue with the mutation; identical rendered payloads make retries safe.
  const emailRecord = await tx.accountEmail.create({
    data: {
      key,
      userId: input.recipientId,
      recipient: recipient.email,
      sender: emailSender(),
      groupParticipantId: input.participantId,
      groupEmailKind: input.kind,
      subject: t(
        input.kind === "INVITED"
          ? "You're invited to a group reservation"
          : "Someone joined your group reservation",
      ),
      html: await render(email),
      text: await render(email, { plainText: true }),
    },
    select: { id: true },
  });
  return emailRecord.id;
}

const pendingAddress = () => ({
  userId: null,
  inviteEmail: { not: null },
  status: "PENDING" as const,
  expiresAt: { gt: new Date() },
});

const findEmailInvitee = async (tx: Prisma.TransactionClient, id: string) => {
  const invitation = await tx.reservationParticipant.findFirst({
    where: {
      id,
      ...pendingAddress(),
      reservation: {
        groupEnabled: true,
        endedAt: null,
        user: { emailVerified: true },
        wish: {
          hidden: false,
          fulfilledAt: null,
          wishlist: {
            publication: "PUBLISHED",
            archivedAt: null,
            reservationsEnabled: true,
          },
        },
      },
    },
    select: {
      inviteEmail: true,
      inviterId: true,
      reservationId: true,
      reservation: {
        select: {
          userId: true,
          wish: {
            select: {
              wishlistId: true,
              wishlist: { select: { visibility: true, ownerId: true } },
            },
          },
        },
      },
    },
  });
  if (
    !invitation?.inviteEmail ||
    invitation.inviterId !== invitation.reservation.userId
  )
    return null;
  const organizerId = invitation.reservation.userId;
  const { wishlistId, wishlist } = invitation.reservation.wish;
  const recipient = await tx.user.findFirst({
    where: {
      email: invitation.inviteEmail,
      ...contactableBy(organizerId),
      id: { not: organizerId },
      ...eligibleGroupPeople(wishlistId, wishlist),
      reservationParticipants: {
        none: { reservationId: invitation.reservationId },
      },
    },
    select: { id: true },
  });
  if (
    !recipient ||
    !(await tx.wishlist.count({
      where: {
        id: wishlistId,
        ...commitmentLists(organizerId),
        publication: "PUBLISHED",
      },
    }))
  )
    return null;
  return { invitation, organizerId, recipientId: recipient.id };
};

export const queueGroupEmailInvitation = (id: string) =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(8108, 1)::text`;
    const claim = await tx.reservationParticipant.updateMany({
      where: { id, ...pendingAddress(), emailProcessedAt: null },
      data: { emailProcessedAt: new Date() },
    });
    if (!claim.count)
      return (
        await tx.accountEmail.findUnique({
          where: { key: `group/INVITED/${id}` },
          select: { id: true },
        })
      )?.id;

    const match = await findEmailInvitee(tx, id);
    if (!match) return;
    try {
      // These counters never affect the organizer's named invitations or picker.
      await consumeRateLimit(
        "reservation-group-email-pair",
        `${match.organizerId}:${match.recipientId}`,
        3,
        24 * 60 * 60 * 1000,
        tx,
      );
      await consumeRateLimit(
        "reservation-group-email-recipient",
        match.recipientId,
        10,
        60 * 60 * 1000,
        tx,
      );
    } catch (error) {
      if (error instanceof AuthError) return;
      throw error;
    }
    return queueGroupEmail(tx, {
      participantId: id,
      reservationId: match.invitation.reservationId,
      recipientId: match.recipientId,
      actorId: match.organizerId,
      kind: "INVITED",
    });
  });

export const queuePendingGroupEmailInvitations = async () => {
  await prisma.reservationParticipant.deleteMany({
    where: {
      userId: null,
      OR: [{ expiresAt: { lte: new Date() } }, { status: "REVOKED" }],
    },
  });
  const pending = await prisma.reservationParticipant.findMany({
    where: { ...pendingAddress(), emailProcessedAt: null },
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    take: 20,
    select: { id: true },
  });
  for (const { id } of pending) await queueGroupEmailInvitation(id);
};

export async function isGroupEmailCurrent(email: {
  groupParticipantId: string | null;
  groupEmailKind: GroupEmailKind | null;
  userId: string;
}) {
  if (!email.groupParticipantId) return email.groupEmailKind === null;
  if (!email.groupEmailKind) return false;
  const invited = email.groupEmailKind === "INVITED";
  if (invited) {
    const address = await prisma.reservationParticipant.findUnique({
      where: { id: email.groupParticipantId },
      select: { inviteEmail: true },
    });
    if (address?.inviteEmail) {
      const match = await findEmailInvitee(prisma, email.groupParticipantId);
      return match?.recipientId === email.userId;
    }
  }
  const person = await prisma.reservationParticipant.findFirst({
    where: {
      id: email.groupParticipantId,
      status: invited ? "PENDING" : "ACCEPTED",
      ...(invited
        ? { userId: email.userId, expiresAt: { gt: new Date() } }
        : {}),
      user: { emailVerified: true },
      reservation: {
        groupEnabled: true,
        endedAt: null,
        ...(!invited ? { userId: email.userId } : {}),
        user: { emailVerified: true },
        wish: {
          hidden: false,
          fulfilledAt: null,
          wishlist: {
            ...commitmentLists(email.userId),
            publication: "PUBLISHED",
            ...(invited
              ? { reservationsEnabled: true, AND: visibleOwner(email.userId) }
              : {}),
          },
        },
      },
    },
    select: {
      userId: true,
      inviterId: true,
      reservation: {
        select: { userId: true, wish: { select: { wishlistId: true } } },
      },
    },
  });
  if (
    !person?.userId ||
    (await contactStopped(prisma, person.userId, person.reservation.userId)) ||
    (invited && person.inviterId !== person.reservation.userId)
  )
    return false;
  // Recheck both sides' access; an email never restores a stale invitation.
  const listId = person.reservation.wish.wishlistId;
  for (const userId of new Set([person.userId, person.reservation.userId])) {
    if (
      !(await prisma.wishlist.count({
        where: {
          id: listId,
          ...commitmentLists(userId),
          publication: "PUBLISHED",
        },
      }))
    )
      return false;
  }
  return true;
}
