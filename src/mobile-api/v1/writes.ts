import { createHash } from "node:crypto";
import { limitSourceRequest } from "@/features/auth/service/request-limit";
import {
  attachStagedImage,
  stageImage,
  stageNewCover,
} from "@/features/media/service/media";
import { MediaError } from "@/features/media/types";
import { checkPost } from "@/features/moderation/service/posting";
import { PremiumError } from "@/features/premium/service/entitlements";
import {
  cancelInTransaction,
  limitChanges,
  ReservationError,
  reserveInTransaction,
  revokeInTransaction,
} from "@/features/reservation/service/reservations";
import { createWishInTransaction } from "@/features/wish/service/wishes";
import {
  refreshCreatedList,
  refreshReservation,
  refreshWish,
} from "@/features/wishlist/refresh";
import {
  createWishlistInTransaction,
  WishlistError,
} from "@/features/wishlist/service/lists";
import { lockWishlist } from "@/features/wishlist/service/lock";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import { Prisma } from "@/generated/prisma/client";
import {
  backgroundEvents,
  publishBackgroundEvents,
} from "@/lib/background-events";
import { prisma } from "@/lib/prisma";
import { mobileAccess } from "./access";
import {
  createdResponse,
  createListRequest,
  reserveRequest,
  revokeRequest,
} from "./contracts";
import {
  ApiError,
  creationEndpoint,
  dailyEndpoint,
  done,
  json,
  parseFlatJson,
  readJsonBody,
  supportsDailyUse,
} from "./http";
import { commit, operationActor } from "./operations";
import { canAddOwnerWish } from "./owner-list";
import { readImageForm, readWishBody } from "./uploads";

type Context<Keys extends string> = { params: Promise<Record<Keys, string>> };
function validateIds(...ids: string[]) {
  if (ids.some((id) => !wishlistIdSchema.safeParse(id).success))
    throw new ApiError(400, "invalid_request");
}
async function save(...args: Parameters<typeof commit>) {
  try {
    return await commit(...args);
  } catch (error) {
    if (error instanceof PremiumError)
      throw new ApiError(403, "premium_required");
    if (error instanceof WishlistError) throw new ApiError(404, "not_found");
    if (error instanceof MediaError) throw new ApiError(400, "invalid_request");
    if (
      error instanceof ReservationError ||
      (error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2003", "P2025", "P2034"].includes(error.code))
    )
      throw new ApiError(409, "unavailable");
    throw error;
  }
}
const created = (id: string) => json(createdResponse.parse({ id }), 201);
export const addList = creationEndpoint(async (request) => {
  const actor = await operationActor(request);
  const multipart = /^multipart\/form-data;/i.test(
    request.headers.get("content-type") ?? "",
  );
  if (multipart && !supportsDailyUse())
    throw new ApiError(400, "invalid_request");
  const upload = multipart ? await readImageForm(request, "list") : undefined;
  const { access, ...fields } = upload
    ? parseFlatJson(upload.fields, createListRequest)
    : await readJsonBody(request, createListRequest, 16384);
  if (
    mobileAccess().mode === "owner-create" &&
    (access !== "PRIVATE" ||
      fields.reservationsEnabled ||
      (fields.theme ?? "classic") !== "classic")
  )
    throw new ApiError(400, "invalid_request");
  const input = {
    ...fields,
    theme: fields.theme ?? "classic",
    visibility:
      access === "PRIVATE" ? ("PRIVATE" as const) : ("PUBLIC" as const),
    publication:
      access === "HIDDEN" ? ("DRAFT" as const) : ("PUBLISHED" as const),
  };
  const bytes = upload && Buffer.from(await upload.file.arrayBuffer());
  const { id } = await save(actor, {
    kind: "list",
    input: bytes
      ? [input, upload?.alt, createHash("sha256").update(bytes).digest("hex")]
      : input,
    prepare: bytes
      ? async () => {
          checkPost(input);
          return stageNewCover(actor.userId, upload?.alt || input.title, bytes);
        }
      : undefined,
    run: async (tx, imageId) => {
      const result = await createWishlistInTransaction(tx, actor.userId, input);
      if (imageId)
        await attachStagedImage(
          tx,
          actor.userId,
          { kind: "list", listId: result.id },
          imageId,
        );
      return result;
    },
  });
  refreshCreatedList(id);
  return created(id);
});
export const addWish = creationEndpoint(
  async (request, { params }: Context<"listId">) => {
    const actor = await operationActor(request);
    const { listId } = await params;
    validateIds(listId);
    const restricted = mobileAccess().mode === "owner-create";
    const { data, photo } = await readWishBody(request);
    const { id } = await save(actor, {
      kind: "wish",
      listId,
      input: [
        data,
        photo?.alt,
        photo && createHash("sha256").update(photo.bytes).digest("hex"),
      ],
      prepare: photo
        ? async () => {
            if (
              restricted &&
              !(await canAddOwnerWish(prisma, actor.userId, listId))
            )
              throw new ApiError(404, "not_found");
            checkPost(data);
            return stageImage(
              actor.userId,
              { kind: "list", listId },
              photo.alt,
              photo.bytes,
            );
          }
        : undefined,
      run: async (tx, imageId) => {
        if (restricted) {
          // A website edit can change the audience while a photo uploads.
          await lockWishlist(tx, listId);
          if (!(await canAddOwnerWish(tx, actor.userId, listId)))
            throw new ApiError(404, "not_found");
        }
        return createWishInTransaction(tx, actor.userId, listId, data, imageId);
      },
    });
    refreshWish(listId, id);
    return created(id);
  },
);

export const reserve = dailyEndpoint(
  async (request, { params }: Context<"listId" | "wishId">) => {
    const actor = await operationActor(request);
    const { listId, wishId } = await params;
    validateIds(listId, wishId);
    await readJsonBody(request, reserveRequest);
    await limitSourceRequest("reservation-change");
    await limitChanges(actor.userId);
    const { id, emailId } = await save(actor, {
      kind: "reserve",
      listId,
      wishId,
      input: {},
      run: (tx) => reserveInTransaction(tx, actor.userId, listId, wishId),
    });
    if (emailId)
      await publishBackgroundEvents(backgroundEvents.accountEmail, [emailId]);
    refreshReservation(listId, wishId);
    return created(id);
  },
);
export const cancel = dailyEndpoint(
  async (
    request,
    { params }: Context<"listId" | "wishId" | "reservationId">,
  ) => {
    const actor = await operationActor(request);
    const { listId, wishId, reservationId } = await params;
    validateIds(listId, wishId, reservationId);
    await limitSourceRequest("reservation-change");
    await limitChanges(actor.userId);
    await save(actor, {
      kind: "cancel",
      listId,
      wishId,
      reservationId,
      input: {},
      run: async (tx) => {
        await cancelInTransaction(
          tx,
          actor.userId,
          listId,
          wishId,
          reservationId,
          true,
        );
        return { id: reservationId };
      },
    });
    refreshReservation(listId, wishId);
    return done();
  },
);

export const revoke = dailyEndpoint(
  async (
    request,
    { params }: Context<"listId" | "wishId" | "reservationId">,
  ) => {
    const actor = await operationActor(request);
    const { listId, wishId, reservationId } = await params;
    validateIds(listId, wishId, reservationId);
    const input = await readJsonBody(request, revokeRequest);
    await limitSourceRequest("reservation-change");
    await limitChanges(actor.userId);
    await save(actor, {
      kind: "revoke",
      listId,
      wishId,
      reservationId,
      input,
      run: async (tx) => {
        await revokeInTransaction(
          tx,
          actor.userId,
          listId,
          wishId,
          reservationId,
          true,
        );
        return { id: reservationId };
      },
    });
    refreshReservation(listId, wishId);
    return done();
  },
);
