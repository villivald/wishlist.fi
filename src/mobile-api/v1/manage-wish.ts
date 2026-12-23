import { createHash } from "node:crypto";
import { limitAuthRequest } from "@/features/auth/service/request-limit";
import { visibleOwner } from "@/features/discovery/service/access";
import { imageSelection, MediaError } from "@/features/media/types";
import { readableWishes } from "@/features/wish/service/access";
import {
  readWishDestinations,
  reservedMoveMessage,
  transferWishes,
} from "@/features/wish/service/transfer";
import {
  deleteWish,
  transitionWish,
  updateWish,
  WishError,
} from "@/features/wish/service/wishes";
import { priceInputValue } from "@/features/wish/utils/money";
import { listAccess } from "@/features/wishlist/list-access";
import { refreshWish } from "@/features/wishlist/refresh";
import { manageableLists } from "@/features/wishlist/service/access";
import { WishlistError } from "@/features/wishlist/service/lists";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  done,
  json,
  parseFlatJson,
  readJsonBody,
} from "./http";
import { readImageForm } from "./uploads";
import {
  transferred,
  type WishAddress,
  wishAddress,
  wishCommand,
  wishMode,
  wishReview,
} from "./wish-actions";

type Context = { params: Promise<WishAddress> };
async function actor(request: Request, context: Context) {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const parsed = wishAddress.safeParse(await context.params);
  if (!parsed.success) throw new ApiError(400, "invalid_request");
  return { ...parsed.data, userId: user.id, sessionId: session.id };
}
type Actor = Awaited<ReturnType<typeof actor>>;

async function snapshot(
  db: Prisma.TransactionClient,
  { userId, listId, wishId }: Actor,
  copy: boolean,
) {
  const row = await db.wish.findFirst({
    where: {
      id: wishId,
      wishlistId: listId,
      ...(copy
        ? {
            AND: [
              readableWishes(userId, true),
              { wishlist: visibleOwner(userId) },
            ],
          }
        : { wishlist: manageableLists(userId) }),
    },
    select: {
      id: true,
      updatedAt: true,
      title: true,
      description: true,
      externalUrl: true,
      priceMinor: true,
      currency: true,
      priority: true,
      hidden: true,
      fulfilledAt: true,
      image: imageSelection,
      wishlist: {
        select: {
          title: true,
          ownerId: true,
          visibility: true,
          publication: true,
        },
      },
      reservations: { where: { endedAt: null }, select: { id: true }, take: 1 },
    },
  });
  if (!row) throw new ApiError(404, "not_found");
  // Include reservation replacement and artwork changes without exposing identities.
  const version = createHash("sha256")
    .update(JSON.stringify([userId, listId, copy, row]))
    .digest("hex");
  return { row, version };
}

export const reviewWish = dailyEndpoint(
  async (request, context: Context) => {
    const who = await actor(request, context);
    const parsed = wishMode.safeParse(
      new URL(request.url).searchParams.get("mode"),
    );
    if (!parsed.success) throw new ApiError(400, "invalid_request");
    const mode = parsed.data;
    const { row, version } = await snapshot(prisma, who, mode === "copy");
    const choices =
      mode === "manage"
        ? []
        : await readWishDestinations(who.userId, who.listId, mode);
    return json(
      wishReview.parse({
        listId: who.listId,
        wishId: row.id,
        title: row.title,
        version,
        listTitle: row.wishlist.title,
        access: listAccess(row.wishlist),
        hidden: row.hidden,
        fulfilled: !!row.fulfilledAt,
        reserved: row.reservations.length > 0,
        image: row.image,
        fields:
          mode === "manage"
            ? {
                title: row.title,
                description: row.description ?? "",
                externalUrl: row.externalUrl ?? "",
                price: priceInputValue(row.priceMinor),
                currency: row.currency ?? "EUR",
                priority: String(row.priority ?? ""),
                hidden: row.hidden,
              }
            : null,
        destinations: choices.map((list) => ({
          id: list.id,
          title: list.title,
          ownerUsername: list.owner?.username ?? null,
          access: listAccess(list),
        })),
      }),
    );
  },
  ["mode"],
);

export const changeWish = dailyEndpoint(async (request, context: Context) => {
  const who = await actor(request, context);
  const { userId, sessionId, listId, wishId } = who;
  await limitAuthRequest("manage-wish", userId, 60);
  const upload = /^multipart\/form-data;/i.test(
    request.headers.get("content-type") ?? "",
  )
    ? await readImageForm(request, "wish")
    : undefined;
  const input = upload
    ? parseFlatJson(upload.fields, wishCommand)
    : await readJsonBody(request, wishCommand, 32768);
  if (!!upload !== (input.action === "save" && input.photoAction === "replace"))
    throw new ApiError(400, "invalid_request");

  // The shared desktop services run this after locking the user and all affected lists.
  const check = async (tx: Prisma.TransactionClient) => {
    const session = await tx.session.findFirst({
      where: {
        id: sessionId,
        userId,
        channel: "MOBILE",
        expiresAt: { gt: new Date() },
        user: { emailVerified: true, suspendedByReport: null },
      },
      select: { id: true },
    });
    if (!session) throw new ApiError(401, "session_required");
    const { row, version } = await snapshot(tx, who, input.action === "copy");
    if (input.version !== version) throw new ApiError(409, "stale_version");
    if (
      input.action === "save" &&
      row.hidden !== input.hidden &&
      !input.confirmed
    )
      throw new ApiError(400, "invalid_request");
  };
  try {
    if (input.action === "save") {
      const image = upload
        ? {
            bytes: Buffer.from(await upload.file.arrayBuffer()),
            alt: upload.alt,
          }
        : input.photoAction === "remove"
          ? null
          : undefined;
      await updateWish(userId, listId, wishId, input, image, check);
    } else if (input.action === "move" || input.action === "copy") {
      const results = await transferWishes(
        userId,
        listId,
        wishId,
        input.action,
        input.destinations,
        input.action === "copy" ? input.requestId : undefined,
        check,
      );
      if (input.action === "move") refreshWish(listId, wishId);
      for (const item of results) refreshWish(item.destinationId, item.id);
      return json(
        transferred.parse(
          results.map((item) => ({
            listId: item.destinationId,
            wishId: item.id,
          })),
        ),
      );
    } else if (input.action === "delete") {
      await deleteWish(userId, listId, wishId, check);
    } else {
      await transitionWish(userId, listId, wishId, input.action, check);
    }
    refreshWish(listId, wishId);
    return done();
  } catch (error) {
    if (error instanceof MediaError) throw new ApiError(400, "invalid_request");
    if (error instanceof WishlistError) throw new ApiError(404, "not_found");
    if (error instanceof WishError)
      throw new ApiError(
        409,
        error.message === reservedMoveMessage ? "unavailable" : "stale_version",
      );
    throw error;
  }
});
