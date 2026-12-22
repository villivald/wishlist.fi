import { limitSourceRequest } from "@/features/auth/service/request-limit";
import { guestHeaders } from "@/features/guest/http";
import {
  GuestCredential,
  readGuestImage,
  readGuestList,
  readGuestWish,
  readGuestWishes,
  resolveGuestLink,
} from "@/features/guest/service/access";
import { readImageVariant } from "@/features/media/service/variants";
import { resolveListTheme } from "@/features/premium/themes";
import { generateRandomToken, hashToken } from "@/utils/crypto";
import {
  guestDetail,
  guestPage,
  guestRead,
  guestSession,
} from "./guest-contracts";
import { ApiError, endpoint, json, readJsonBody } from "./http";

// Test-only single-process gateway. Keep only digests, never the URL fragment.
// A restart invalidates all handles. Reopening the link repeats authorization.
type Visit = { listId: string; expires: number; access: GuestCredential };
const visits = new Map<string, Visit>();
const missing = () => new ApiError(404, "not_found");
export const guest = endpoint(async (request) => {
  if (request.headers.has("authorization") || request.headers.has("cookie"))
    throw new ApiError(400, "invalid_request");
  const input = await readJsonBody(request, guestRead, 1024);
  if (input.action === "open") {
    await limitSourceRequest("guest-open");
    const access = new GuestCredential(input.token);
    const link = await resolveGuestLink(access);
    if (!link) throw missing();
    const now = Date.now();
    for (const [key, value] of visits)
      if (value.expires <= now) visits.delete(key);
    if (visits.size >= 1024) throw new ApiError(503, "server_error");
    const credential = generateRandomToken();
    const expires = Math.min(link.expiresAt.getTime(), now + 15 * 60 * 1000);
    visits.set(hashToken(credential), {
      listId: link.wishlistId,
      access,
      expires,
    });
    return json(
      guestSession.parse({
        credential,
        listId: link.wishlistId,
        expiresAt: new Date(expires).toISOString(),
      }),
    );
  }
  const visit = visits.get(hashToken(input.credential));
  const { listId } = input;
  if (!visit || visit.expires <= Date.now() || visit.listId !== listId)
    throw missing();
  const { access } = visit;
  if (input.action === "image") {
    const source = await readGuestImage(listId, input.imageId, access);
    if (
      !source ||
      (input.width !== null && !source.variantWidths.includes(input.width))
    )
      throw missing();
    const body = await readImageVariant(source, input.width);
    if (!body) throw missing();
    try {
      const current = await readGuestImage(listId, input.imageId, access);
      if (current?.pathname !== source.pathname || visit.expires <= Date.now())
        throw missing();
      return new Response(body as BodyInit, {
        headers: { ...guestHeaders, "Content-Type": "image/webp" },
      });
    } catch (error) {
      if (body instanceof ReadableStream) await body.cancel();
      throw error;
    }
  }
  if (input.action === "wish") {
    const wish = await readGuestWish(listId, input.wishId, access);
    if (!wish || visit.expires <= Date.now()) throw missing();
    return json(guestDetail.parse(wish));
  }
  const { wishes, ...pagination } = await readGuestWishes(
    listId,
    access,
    input.page,
  );
  const list = await readGuestList(listId, access);
  if (!list || visit.expires <= Date.now()) throw missing();
  return json(
    guestPage.parse({
      ...list,
      theme: resolveListTheme(list.theme),
      ...pagination,
      items: wishes.map(
        ({ id, title, image, priority, priceMinor, currency }) => ({
          id,
          title,
          image,
          priority,
          priceMinor,
          currency,
        }),
      ),
    }),
  );
});
