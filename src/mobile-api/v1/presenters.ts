import type { readWish } from "@/features/wish/service/wishes";
import { resolveLocale } from "@/i18n/config";
import type { validateSession } from "@/lib/lucia";
import { reservationSummary, sessionResponse } from "./contracts";

type Session = Awaited<ReturnType<typeof validateSession>>;

export const presentSession = ({ user, session }: Session) => {
  if (!user || !session) return null;
  return sessionResponse.parse({
    user: {
      id: user.id,
      username: user.username,
      emailVerified: user.emailVerified,
      locale: resolveLocale(user.locale),
    },
    expiresAt: session.expiresAt.toISOString(),
  });
};

type Wish = NonNullable<Awaited<ReturnType<typeof readWish>>>;

// A null result suppresses the entire detail response, including its artwork.
export const presentReservation = (
  wish: Pick<
    Wish,
    | "canManage"
    | "canReserve"
    | "isReserved"
    | "isReservedByYou"
    | "isGroupReservation"
    | "reservationId"
  > | null,
) => {
  if (!wish) return null;
  if (!wish.isReserved) {
    return reservationSummary.parse({
      state: wish.canReserve ? "available" : "disabled",
    });
  }
  if (!wish.reservationId || !(wish.isReservedByYou || wish.canManage))
    return null;
  const state = wish.isReservedByYou
    ? wish.isGroupReservation
      ? "group"
      : "mine"
    : "reserved";
  return reservationSummary.parse({ state, reservationId: wish.reservationId });
};
