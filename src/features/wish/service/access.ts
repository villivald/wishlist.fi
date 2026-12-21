import { participantReservation } from "@/features/reservation/service/access";
import {
  commitmentLists,
  manageableLists,
  readableLists,
} from "@/features/wishlist/service/access";
import type { Prisma } from "@/generated/prisma/client";

export const readableWishes = (
  userId: string | null,
  includeOwnReservation = false,
): Prisma.WishWhereInput => ({
  OR: [
    ...(userId ? [{ wishlist: manageableLists(userId) }] : []),
    {
      hidden: false,
      fulfilledAt: null,
      OR: [
        {
          wishlist: readableLists(userId),
          reservations: { none: { endedAt: null } },
        },
        ...(includeOwnReservation && userId
          ? [
              {
                wishlist: commitmentLists(userId),
                reservations: {
                  some: participantReservation(userId),
                },
              },
            ]
          : []),
      ],
    },
  ],
});
