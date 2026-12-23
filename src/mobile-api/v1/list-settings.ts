import { createHash } from "node:crypto";
import { limitAuthRequest } from "@/features/auth/service/request-limit";
import { AuthError } from "@/features/auth/service/security";
import {
  attachStagedImage,
  detachImage,
  stageImage,
} from "@/features/media/service/media";
import { MediaError } from "@/features/media/types";
import { checkPost } from "@/features/moderation/service/posting";
import {
  PremiumError,
  readPremiumAccess,
} from "@/features/premium/service/entitlements";
import {
  lockSharing,
  requireAdmin,
  SharingError,
} from "@/features/sharing/service/access";
import { setListAccessInTransaction } from "@/features/sharing/service/list-access";
import { listAccess } from "@/features/wishlist/list-access";
import { refreshList } from "@/features/wishlist/refresh";
import {
  deleteWishlistInTransaction,
  readManagedWishlist,
  updateWishlistInTransaction,
  WishlistError,
} from "@/features/wishlist/service/lists";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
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
import {
  listReview,
  listSettings,
  type SettingsAction,
  settingsAction,
} from "./records";
import { readImageForm } from "./uploads";

type Context = { params: Promise<{ listId: string }> };
async function editor(request: Request, { params }: Context) {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  const { listId } = await params;
  if (!wishlistIdSchema.safeParse(listId).success)
    throw new ApiError(400, "invalid_request");
  return { listId, userId: user.id, sessionId: session.id };
}
const revision = (values: unknown) =>
  createHash("sha256").update(JSON.stringify(values)).digest("hex");
type Managed = NonNullable<Awaited<ReturnType<typeof readManagedWishlist>>>;
function version(list: Managed) {
  return revision([
    list.id,
    list.ownerId,
    list.title,
    list.description,
    list.publication,
    list.visibility,
    list.reservationsEnabled,
    list.theme,
    list.image?.id,
    list.image?.alt,
  ]);
}

export const readSettings = dailyEndpoint(async (request, context: Context) => {
  const { listId, userId } = await editor(request, context);
  const list = await readManagedWishlist(listId, userId);
  if (!list) throw new ApiError(404, "not_found");
  const { ownerId, publication, ...fields } = list;
  const premiumActive =
    !!ownerId && (await readPremiumAccess(ownerId, prisma)).plan === "PREMIUM";
  return json(
    listSettings.parse({
      ...fields,
      access: listAccess({ publication, visibility: list.visibility }),
      version: version(list),
      premiumActive,
    }),
  );
});

// Membership, settings and reservations all serialize on the same list.
// Bind confirmation to the exact affected rows without exposing their IDs.
async function review(
  tx: Prisma.TransactionClient,
  list: Managed,
  input: Exclude<SettingsAction, { action: "delete" }>,
) {
  const hiding = input.access === "HIDDEN" && list.publication === "PUBLISHED";
  const reservations = hiding
    ? await tx.reservation.findMany({
        where: { wish: { wishlistId: list.id }, endedAt: null },
        select: { id: true, wish: { select: { title: true } } },
        orderBy: { id: "asc" },
      })
    : [];
  const links =
    list.publication === "DRAFT" && input.access !== "HIDDEN"
      ? await tx.guestLink.findMany({
          where: {
            wishlistId: list.id,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
          orderBy: { id: "asc" },
        })
      : [];
  const confirmation = revision([
    input.version,
    input.access,
    input.reservationsEnabled,
    reservations,
    links,
  ]);
  return { confirmation, reservations, guestLinks: links.length };
}

async function apply(
  tx: Prisma.TransactionClient,
  actor: Awaited<ReturnType<typeof editor>>,
  input: SettingsAction,
  imageId?: string,
) {
  const { userId, listId, sessionId } = actor;
  const { role } = await lockSharing(tx, userId, sessionId, listId);
  requireAdmin(role);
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
  const list = await readManagedWishlist(listId, userId, tx);
  if (!list) throw new ApiError(404, "not_found");
  if (version(list) !== input.version) throw new ApiError(409, "stale_version");
  if (input.action === "delete") {
    await deleteWishlistInTransaction(tx, userId, listId);
    return;
  }
  const current = listAccess(list);
  const needsReview =
    input.access !== current ||
    (list.reservationsEnabled && !input.reservationsEnabled);
  const result = needsReview ? await review(tx, list, input) : undefined;
  if (input.action === "review") {
    if (!result) throw new ApiError(400, "invalid_request");
    return listReview.parse({
      confirmation: result.confirmation,
      guestLinks: result.guestLinks,
      titles: result.reservations.map((row) => row.wish.title),
    });
  }
  if (input.confirmation !== result?.confirmation)
    throw new ApiError(409, "stale_version");
  const target = { kind: "list", listId } as const;
  if (imageId) await attachStagedImage(tx, userId, target, imageId);
  else if (input.photoAction === "remove")
    await detachImage(tx, userId, target);
  // The website services validate the owner's plan and moderate the final
  // content before the new audience can see it. All changes roll back together.
  await updateWishlistInTransaction(tx, userId, listId, input);
  if (input.access !== current)
    await setListAccessInTransaction(tx, userId, sessionId, listId, {
      access: input.access,
      expectedAccess: current,
      confirmedReservationIds: result?.reservations.map((row) => row.id),
    });
}

export const changeSettings = dailyEndpoint(
  async (request, context: Context) => {
    const actor = await editor(request, context);
    await limitAuthRequest("list-settings", actor.userId, 60);
    const upload = /^multipart\/form-data;/i.test(
      request.headers.get("content-type") ?? "",
    )
      ? await readImageForm(request, "settings")
      : undefined;
    const input = upload
      ? parseFlatJson(upload.fields, settingsAction)
      : await readJsonBody(request, settingsAction, 32768);
    if (
      !!upload !== (input.action === "save" && input.photoAction === "replace")
    )
      throw new ApiError(400, "invalid_request");
    try {
      let imageId: string | undefined;
      if (upload && input.action === "save") {
        checkPost(input);
        imageId = await stageImage(
          actor.userId,
          { kind: "list", listId: actor.listId },
          upload.alt || input.title,
          Buffer.from(await upload.file.arrayBuffer()),
        );
      }
      const result = await prisma.$transaction(
        (tx) => apply(tx, actor, input, imageId),
        { timeout: 10000 },
      );
      if (result) return json(result);
    } catch (error) {
      if (error instanceof AuthError)
        throw new ApiError(401, "session_required");
      if (error instanceof SharingError || error instanceof WishlistError)
        throw new ApiError(404, "not_found");
      if (error instanceof PremiumError)
        throw new ApiError(403, "premium_required");
      if (error instanceof MediaError)
        throw new ApiError(400, "invalid_request");
      throw error;
    }
    refreshList(actor.listId);
    return done();
  },
);
