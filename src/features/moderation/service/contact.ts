import { listAcceptancePrefix } from "@/features/sharing/service/acceptance-key";
import type { Prisma } from "@/generated/prisma/client";

// Use both directions without disclosing which account initiated a block.
export const contactableBy = (...ids: string[]) =>
  ({
    blockedBy: { none: { blockerId: { in: ids } } },
    blocks: { none: { blockedId: { in: ids } } },
  }) satisfies Prisma.UserWhereInput;

export async function transferCandidates(
  tx: Prisma.TransactionClient,
  userId: string,
  ids: string[],
) {
  if (!ids.length) return [];
  const people = await tx.user.findMany({
    where: {
      id: { in: ids, not: userId },
      emailVerified: true,
      ...contactableBy(userId),
    },
    select: { id: true },
  });
  return people.map((person) => person.id);
}

export const contactStopped = async (
  tx: Prisma.TransactionClient,
  recipient: string,
  ...senders: string[]
) =>
  !!(await tx.accountBlock.findFirst({
    where: {
      OR: [
        { blockerId: recipient, blockedId: { in: senders } },
        { blockedId: recipient, blockerId: { in: senders } },
      ],
    },
    select: { id: true },
  }));

export async function addressStopped(
  tx: Prisma.TransactionClient,
  email: string,
  ...senders: string[]
) {
  const person = await tx.user.findUnique({
    where: { email },
    select: { id: true },
  });
  return person !== null && contactStopped(tx, person.id, ...senders);
}

// Called under the same advisory lock as acceptance and ownership changes.
export async function revokeContact(
  tx: Prisma.TransactionClient,
  sender: string,
  recipient: { id: string; email: string },
  now: Date,
) {
  await tx.invitation.updateMany({
    where: {
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
      AND: [
        { OR: [{ inviterId: sender }, { wishlist: { ownerId: sender } }] },
        {
          OR: [
            { recipientId: recipient.id },
            { recipientId: null, email: recipient.email },
          ],
        },
      ],
    },
    data: { revokedAt: now },
  });
  // Acceptance receipts are queued separately and must not reopen contact.
  const receipts = await tx.invitation.findMany({
    where: {
      inviterId: sender,
      acceptedAt: { not: null },
      OR: [
        { recipientId: recipient.id },
        { recipientId: null, email: recipient.email },
      ],
    },
    select: { id: true },
  });
  await tx.accountEmail.updateMany({
    where: {
      sentAt: null,
      canceledAt: null,
      OR: [
        {
          userId: sender,
          key: { in: receipts.map((row) => listAcceptancePrefix + row.id) },
        },
        {
          userId: recipient.id,
          groupParticipant: { inviterId: sender },
          groupEmailKind: "INVITED",
        },
        {
          userId: sender,
          groupParticipant: { userId: recipient.id },
          groupEmailKind: "ACCEPTED",
        },
      ],
    },
    data: { canceledAt: now, claimId: null, html: "", text: "" },
  });
  await tx.reservationParticipant.updateMany({
    where: { inviterId: sender, userId: recipient.id, status: "PENDING" },
    data: { status: "REVOKED" },
  });
  // An address invitation which cannot be accepted looks just like a private
  // decline to the organizer. It expires normally and never becomes valid again.
  await tx.reservationParticipant.updateMany({
    where: {
      inviterId: sender,
      userId: null,
      inviteEmail: recipient.email,
      status: "PENDING",
    },
    data: { status: "DECLINED", emailProcessedAt: now },
  });
}
