import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { consumeRateLimit } from "@/features/auth/service/security";
import { guestHeaders } from "@/features/guest/http";
import {
  createGuestLink,
  readGuestLinks,
  revokeGuestLink,
} from "@/features/guest/service/links";
import { readPremiumAccess } from "@/features/premium/service/entitlements";
import { readSharingCard } from "@/features/premium/service/sharing-card";
import { refreshSharing } from "@/features/sharing/changes";
import { revalidatePath } from "@/i18n/server-navigation";
import { guestLinksPath } from "@/paths";
import { mobileAccess } from "./access";
import {
  cardRequest,
  createdLink,
  linkChange,
  linkPage,
} from "./guest-contracts";
import { ApiError, dailyEndpoint, done, json, readJsonBody } from "./http";
import { actor, change, page, validId } from "./sharing";

type Context = { params: Promise<{ listId: string }> };
const missing = () => new ApiError(404, "not_found");
export const links = dailyEndpoint(async (request, context: Context) => {
  const { id } = await actor(request);
  const listId = validId((await context.params).listId);
  const list = await readGuestLinks(listId, id, page(request, "page"));
  if (!list) throw missing();
  const premium =
    !!list.ownerId &&
    (await readPremiumAccess(list.ownerId)).plan === "PREMIUM";
  return json(
    linkPage.parse({
      id: listId,
      page: list.page,
      totalPages: list.totalPages,
      premium,
      hidden: list.publication === "DRAFT",
      items: list.guestLinks.map(({ id, label, expiresAt, revokedAt }) => ({
        id,
        label,
        expiresAt: expiresAt.toISOString(),
        expired: expiresAt.getTime() <= Date.now(),
        revoked: !!revokedAt,
      })),
    }),
  );
}, "page");
export const manageLinks = dailyEndpoint(async (request, context: Context) => {
  const { id, session } = await actor(request);
  const listId = validId((await context.params).listId);
  const input = await readJsonBody(request, linkChange);
  const created = await change(id, async () => {
    await limitSourceRequest(
      input.action === "create" ? "guest-link-create" : "guest-link-revoke",
    );
    if (input.action === "create")
      return createGuestLink(id, session, listId, input, input.hidden);
    await revokeGuestLink(id, session, listId, input.id);
  });
  revalidatePath(guestLinksPath(listId));
  refreshSharing(listId);
  return created
    ? json(
        createdLink.parse({
          ...created,
          expiresAt: created.expiresAt.toISOString(),
        }),
        201,
      )
    : done();
});
export const card = dailyEndpoint(async (request, context: Context) => {
  const { id, session } = await actor(request);
  const listId = validId((await context.params).listId);
  const input = await readJsonBody(request, cardRequest);
  const list = await readSharingCard(id, session, listId);
  if (!list || list.title !== input.title || list.visibility !== input.access)
    throw missing();
  await consumeRateLimit("sharing-card", id, 20, 3600000);
  // Only the existing public sample has an associated website on the paired phone.
  const live = mobileAccess().mode === "owner-daily";
  if (input.sample && (live || listId !== "e2e-mobile-weekend"))
    throw new ApiError(400, "invalid_request");
  const origin = live
    ? "https://wishlist.fi"
    : input.sample
      ? "https://wishlist-sessions-links-66.vercel.app"
      : "https://127.0.0.1:3018";
  const { renderSharingCard } =
    await import("@/features/premium/service/render-sharing-card");
  const bytes = await renderSharingCard(list, input.locale, false, origin);
  const current = await readSharingCard(id, session, listId);
  if (!current || JSON.stringify(current) !== JSON.stringify(list))
    throw missing();
  return new Response(new Uint8Array(bytes), {
    headers: { ...guestHeaders, "Content-Type": "image/png" },
  });
});
