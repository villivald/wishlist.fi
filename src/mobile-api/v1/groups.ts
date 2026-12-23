import { revalidatePath } from "next/cache";
import { limitSourceRequest } from "@/features/auth/service/request-limit";
import {
  cancelGroupEmailInvitation,
  enableReservationGroup,
  GROUP_LIMIT,
  inviteToReservation,
  readGroupInvitations,
  readReservationGroup,
  removeReservationParticipant,
  respondToReservation,
  searchGroupPeople,
  transferReservation,
} from "@/features/reservation/service/groups";
import {
  cancelReservation,
  ReservationError,
  reserveWish,
} from "@/features/reservation/service/reservations";
import { createdResponse } from "./contracts";
import {
  type GroupAction,
  groupAction,
  groupDetails,
  groupInbox,
  groupMatches,
  groupQuery,
  groupStart,
} from "./group-contracts";
import { ApiError, dailyEndpoint, done, json, readJsonBody } from "./http";
import { actor, page, validId } from "./sharing";

type Context = { params: Promise<{ reservationId: string }> };
async function identify(request: Request, context: Context) {
  const { id } = await actor(request);
  return {
    user: id,
    reservation: validId((await context.params).reservationId),
  };
}
const missing = () => new ApiError(404, "not_found");
export const inbox = dailyEndpoint(async (request) => {
  const { id } = await actor(request);
  const { invitations, ...paging } = await readGroupInvitations(
    id,
    page(request, "page"),
  );
  return json(
    groupInbox.parse({
      ...paging,
      items: invitations.map(
        ({ id, reservationId, inviter, expiresAt, reservation }) => ({
          invitationId: id,
          reservationId,
          inviter,
          expiresAt: expiresAt.toISOString(),
          title: reservation.wish.title,
        }),
      ),
    }),
  );
}, "page");
export const details = dailyEndpoint(async (request, context: Context) => {
  const { user, reservation } = await identify(request, context);
  const group = await readReservationGroup(user, reservation);
  if (!group) throw missing();
  const { wishlist, ...wish } = group.wish;
  const base = {
    id: group.id,
    wish: { ...wish, listTitle: wishlist.title },
    enabled: wishlist.reservationsEnabled,
  };
  if (group.pending)
    return json(
      groupDetails.parse({
        ...base,
        role: "invited",
        invitationId: group.invitationId,
        inviter: group.inviter,
        expiresAt: group.expiresAt?.toISOString(),
      }),
    );
  return json(
    groupDetails.parse({
      ...base,
      role: group.organizer ? "organizer" : "participant",
      people: group.people.map((p) => ({
        ...p,
        canTransfer: group.transferable.includes(p.id),
      })),
      management: group.organizer
        ? {
            occupied: group.occupied,
            limit: GROUP_LIMIT,
            favorites: group.favorites,
            invitations: group.invitations.map((i) => ({
              ...i,
              expiresAt: i.expiresAt.toISOString(),
            })),
          }
        : null,
    }),
  );
});
export const search = dailyEndpoint(async (request, context: Context) => {
  const { user, reservation } = await identify(request, context);
  const { query } = await readJsonBody(request, groupQuery);
  const group = await readReservationGroup(user, reservation);
  if (
    !group?.organizer ||
    !group.wish.wishlist.reservationsEnabled ||
    group.occupied >= GROUP_LIMIT
  )
    throw missing();
  return json(
    groupMatches.parse(await searchGroupPeople(user, reservation, query)),
  );
});
async function mutate<T>(run: () => Promise<T>) {
  await limitSourceRequest("reservation-change");
  try {
    const result = await run();
    revalidatePath("/", "layout");
    return result;
  } catch (error) {
    if (error instanceof ReservationError)
      throw new ApiError(409, "unavailable");
    throw error;
  }
}
export const start = dailyEndpoint(async (request) => {
  const { id } = await actor(request);
  const { listId, wishId } = await readJsonBody(request, groupStart);
  const result = await mutate(() => reserveWish(id, listId, wishId, true));
  return json(createdResponse.parse(result), 201);
});
async function apply(user: string, reservation: string, input: GroupAction) {
  switch (input.action) {
    case "convert":
      return enableReservationGroup(user, reservation);
    case "invite":
      return inviteToReservation(user, reservation, input.personId);
    case "email":
      return inviteToReservation(user, reservation, { email: input.email });
    case "accept":
    case "decline":
      return respondToReservation(
        user,
        reservation,
        input.action === "accept",
        input.invitationId,
      );
    case "leave":
      return removeReservationParticipant(user, reservation, user, "accepted");
    case "remove":
      if (input.personId === user) throw missing();
      return removeReservationParticipant(
        user,
        reservation,
        input.personId,
        "accepted",
      );
    case "transfer":
      return transferReservation(user, reservation, input.personId);
    case "withdraw": {
      const group = await readReservationGroup(user, reservation);
      const pending = group?.invitations.find(
        (item) => item.id === input.invitationId,
      );
      if (!group?.organizer || !pending) throw missing();
      return pending.person
        ? removeReservationParticipant(user, reservation, pending.person.id, {
            invitationId: pending.id,
          })
        : cancelGroupEmailInvitation(user, reservation, pending.id);
    }
    case "cancel": {
      const group = await readReservationGroup(user, reservation);
      if (!group?.organizer) throw missing();
      return cancelReservation(
        user,
        group.wish.wishlistId,
        group.wish.id,
        reservation,
      );
    }
  }
}
export const update = dailyEndpoint(async (request, context: Context) => {
  const { user, reservation } = await identify(request, context);
  const input = await readJsonBody(request, groupAction);
  await mutate(() => apply(user, reservation, input));
  return done();
});
