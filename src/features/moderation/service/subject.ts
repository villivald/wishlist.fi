import { publicOwners } from "@/features/discovery/service/access";
import type { Prisma } from "@/generated/prisma/client";
import { hashToken } from "@/utils/crypto";
import type { ReportTarget } from "../report";

const photo = { select: { id: true, alt: true } };
const parent = {
  select: {
    id: true,
    ownerId: true,
    archivedAt: true,
    publication: true,
    visibility: true,
  },
};
type Subject = {
  title: string;
  text?: string | null;
  link?: string | null;
  photo?: { id: string; alt: string } | null;
  listId?: string;
  profileId?: string;
  senderId?: string;
};

// Store only a version check. Later edits must not expose replacement content
// to the queue or let an old review remove it.
function versioned(subject: Subject, revision: unknown) {
  return {
    ...subject,
    version: hashToken(JSON.stringify([subject, revision])),
  };
}

export async function readSubject(
  tx: Prisma.TransactionClient,
  { kind, targetId: id }: ReportTarget,
) {
  switch (kind) {
    case "profile": {
      const row = await tx.user.findFirst({
        where: { id, ...publicOwners },
        select: { username: true, name: true, description: true, image: photo },
      });
      return (
        row &&
        versioned(
          {
            title: "@" + row.username,
            text: [row.name, row.description].filter(Boolean).join("\n"),
            photo: row.image,
            profileId: id,
          },
          row,
        )
      );
    }
    case "list": {
      const row = await tx.wishlist.findFirst({
        where: { id, archivedAt: null },
        select: {
          title: true,
          description: true,
          image: photo,
          ownerId: true,
          publication: true,
          visibility: true,
        },
      });
      return (
        row &&
        versioned(
          {
            title: row.title,
            text: row.description,
            photo: row.image,
            listId: id,
          },
          row,
        )
      );
    }
    case "wish": {
      const row = await tx.wish.findFirst({
        where: { id, wishlist: { archivedAt: null } },
        select: {
          title: true,
          description: true,
          externalUrl: true,
          hidden: true,
          fulfilledAt: true,
          image: photo,
          wishlist: parent,
        },
      });
      return (
        row &&
        versioned(
          {
            title: row.title,
            text: row.description,
            link: row.externalUrl,
            photo: row.image,
            listId: row.wishlist.id,
          },
          row,
        )
      );
    }
    case "image": {
      const row = await tx.media.findFirst({
        where: {
          id,
          state: "READY",
          OR: [{ userId: null }, { user: publicOwners }],
        },
        select: {
          alt: true,
          userId: true,
          wishlist: parent,
          wish: {
            select: {
              id: true,
              hidden: true,
              fulfilledAt: true,
              wishlist: parent,
            },
          },
        },
      });
      if (!row) return null;
      const list = row.wishlist ?? row.wish?.wishlist;
      if (list?.archivedAt || (!list && !row.userId)) return null;
      return versioned(
        {
          title: row.alt,
          photo: { id, alt: row.alt },
          listId: list?.id,
          profileId: row.userId ?? undefined,
        },
        row,
      );
    }
    case "invitation": {
      const row = await tx.invitation.findFirst({
        where: {
          id,
          revokedAt: null,
          acceptedAt: null,
          expiresAt: { gt: new Date() },
          wishlist: { archivedAt: null },
        },
        select: {
          wishlistId: true,
          inviterId: true,
          expiresAt: true,
          emailInviterUsername: true,
          emailListTitle: true,
          inviter: { select: { username: true } },
        },
      });
      return (
        row &&
        versioned(
          {
            title: "@" + (row.emailInviterUsername ?? row.inviter.username),
            text: row.emailListTitle,
            listId: row.wishlistId,
            senderId: row.inviterId,
          },
          row,
        )
      );
    }
    case "groupInvitation": {
      const row = await tx.reservationParticipant.findFirst({
        where: {
          id,
          status: "PENDING",
          expiresAt: { gt: new Date() },
          reservation: { endedAt: null, groupEnabled: true },
        },
        select: {
          expiresAt: true,
          inviterId: true,
          inviter: { select: { username: true } },
          reservation: {
            select: { wish: { select: { title: true, wishlistId: true } } },
          },
        },
      });
      if (!row?.inviter || !row.inviterId) return null;
      return versioned(
        {
          title: "@" + row.inviter.username,
          text: row.reservation.wish.title,
          listId: row.reservation.wish.wishlistId,
          senderId: row.inviterId,
        },
        row,
      );
    }
  }
}

export type ReviewSubject = NonNullable<
  Awaited<ReturnType<typeof readSubject>>
>;
