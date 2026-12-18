"use server";

import {
  type ActionState,
  fromErrorToActionState,
  toActionState,
} from "@/components/form/utils/to-action-state";
import { getAuthOrRedirect } from "@/features/auth/queries/get-auth-or-redirect";
import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { AuthError } from "@/features/auth/service/security";
import { refreshReservation } from "@/features/wishlist/refresh";
import { WishlistError } from "@/features/wishlist/service/lists";
import { redirect } from "@/i18n/server-navigation";
import { reservationsPath, wishPath } from "@/paths";
import {
  cancelReservation,
  ReservationError,
  reserveWish,
  revokeReservation,
} from "../service/reservations";

const actionError = (error: unknown) => {
  if (
    error instanceof ReservationError ||
    error instanceof WishlistError ||
    error instanceof AuthError
  ) {
    return toActionState("ERROR", error.message);
  }

  return fromErrorToActionState(error);
};

export const reserve = async (
  listId: string,
  wishId: string,
  _state: ActionState,
  _data: FormData,
) => {
  const { user } = await getAuthOrRedirect({
    returnTo: wishPath(listId, wishId),
  });

  try {
    await limitSourceRequest("reservation-change");
    await reserveWish(user.id, listId, wishId);
  } catch (error) {
    return actionError(error);
  }

  refreshReservation(listId, wishId);
  return toActionState(
    "SUCCESS",
    "Wish reserved. You can find it in My reservations.",
  );
};

export const cancel = async (
  listId: string,
  wishId: string,
  reservationId: string,
  _state: ActionState,
  _data: FormData,
) => {
  const { user } = await getAuthOrRedirect({
    returnTo: wishPath(listId, wishId),
  });

  try {
    await limitSourceRequest("reservation-change");
    await cancelReservation(user.id, listId, wishId, reservationId);
  } catch (error) {
    return actionError(error);
  }

  refreshReservation(listId, wishId);
  return await redirect(`${reservationsPath}?canceled=1`);
};

export const revoke = async (
  listId: string,
  wishId: string,
  reservationId: string,
  _state: ActionState,
  _data: FormData,
) => {
  const { user } = await getAuthOrRedirect({
    returnTo: wishPath(listId, wishId),
  });

  try {
    await limitSourceRequest("reservation-change");
    await revokeReservation(user.id, listId, wishId, reservationId);
  } catch (error) {
    return actionError(error);
  }

  refreshReservation(listId, wishId);
  return toActionState("SUCCESS", "Reservation revoked.");
};
