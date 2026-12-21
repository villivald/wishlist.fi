import {
  publicLists,
  publicOwners,
  visibleOwner,
} from "@/features/discovery/service/access";
import { contactableBy } from "@/features/moderation/service/contact";
import type { Prisma } from "@/generated/prisma/client";

// Used only after independently checking list and wish access. An invitation
// does not make the general wish/media predicates readable.
export const participantReservation = (
  userId: string,
): Prisma.ReservationWhereInput => ({
  endedAt: null,
  OR: [
    { userId, user: { emailVerified: true } },
    {
      groupEnabled: true,
      participants: {
        some: { userId, status: "ACCEPTED", user: { emailVerified: true } },
      },
    },
  ],
});

export const eligibleGroupPeople = (
  listId: string,
  { visibility, ownerId }: { visibility: string; ownerId: string | null },
): Prisma.UserWhereInput => ({
  emailVerified: true,
  AND: [
    ...(ownerId ? [contactableBy(ownerId)] : []),
    visibility === "PRIVATE"
      ? { memberships: { some: { wishlistId: listId } } }
      : {
          OR: [publicOwners, { memberships: { some: { wishlistId: listId } } }],
        },
  ],
});

export const readGroupInvitee = async (
  tx: Prisma.TransactionClient,
  userId: string,
) => {
  const user = await tx.user.findUnique({
    where: { id: userId, emailVerified: true },
    select: {
      email: true,
      ownedLists: { where: publicLists, take: 1, select: { id: true } },
    },
  });
  return user && { email: user.email, publicOwner: user.ownedLists.length > 0 };
};

export const pendingGroupInvitation = (
  userId: string,
  invitee: Awaited<ReturnType<typeof readGroupInvitee>>,
  now = new Date(),
): Prisma.ReservationParticipantWhereInput => ({
  status: "PENDING",
  inviter: contactableBy(userId),
  AND: [
    {
      reservation: {
        user: contactableBy(userId),
        wish: { wishlist: visibleOwner(userId) },
      },
    },
  ],
  expiresAt: { gt: now },
  OR: [
    { userId, user: { emailVerified: true } },
    ...(invitee
      ? [
          {
            userId: null,
            inviteEmail: invitee.email,
            reservation: {
              userId: { not: userId },
              participants: { none: { userId } },
              wish: {
                wishlist: {
                  OR: [
                    { memberships: { some: { userId } } },
                    ...(invitee.publicOwner
                      ? [{ visibility: { not: "PRIVATE" as const } }]
                      : []),
                  ],
                },
              },
            },
          },
        ]
      : []),
  ],
});
