import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET as collections } from "@/app/api/v1/collections/route";
import { POST as favorite } from "@/app/api/v1/favorites/route";
import { GET as list } from "@/app/api/v1/lists/[listId]/route";
import { POST as revoke } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/reservations/[reservationId]/revoke/route";
import { DELETE as cancel } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/reservations/[reservationId]/route";
import { POST as reserve } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/reservations/route";
import { GET as wish } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/route";
import { GET as lookup } from "@/app/api/v1/operations/current/route";
import { GET as person } from "@/app/api/v1/people/route";
import { GET as reservations } from "@/app/api/v1/reservations/route";
import {
  readFavoriteCounts,
  setFavorite,
} from "@/features/favorites/service/favorites";
import {
  cancelReservation,
  reserveWish,
} from "@/features/reservation/service/reservations";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
vi.mock("@/i18n/server-navigation", () => ({ revalidatePath: vi.fn() }));
assertTestDatabase(process.env);
const actor = () => ({ id: randomUUID(), token: generateRandomToken() });
const owner = actor(),
  admin = actor(),
  reader = actor(),
  other = actor(),
  unverified = actor();
const users = [owner, admin, reader, other, unverified];
beforeAll(async () => {
  await prisma.user.createMany({
    data: users.map(({ id }) => ({
      id,
      username: id,
      email: id + "@example.test",
      emailVerified: id !== unverified.id,
    })),
  });
  for (const user of users)
    await createSession(user.token, user.id, prisma, "MOBILE");
});
afterAll(async () => {
  await prisma.wishlist.deleteMany({ where: { ownerId: owner.id } });
  await prisma.user.deleteMany({
    where: { id: { in: users.map((u) => u.id) } },
  });
  await prisma.$disconnect();
});
async function fixture() {
  const listId = randomUUID(),
    wishId = randomUUID();
  await prisma.wishlist.create({
    data: {
      id: listId,
      title: "June",
      ownerId: owner.id,
      memberships: {
        create: [owner, admin].map((user) => ({
          userId: user.id,
          role: "ADMIN",
        })),
      },
      wishes: { create: { id: wishId, authorId: owner.id, title: "Teapot" } },
    },
  });
  return { listId, wishId, params: Promise.resolve({ listId, wishId }) };
}
function request(
  user = reader,
  body?: unknown,
  key: string = randomUUID(),
  query = "",
  method = body ? "POST" : "GET",
) {
  return new Request("https://localhost/api/v1/test" + query, {
    method,
    headers: {
      authorization: "Bearer " + user.token,
      "content-type": "application/json",
      "idempotency-key": key,
      "x-wishlist-favorites": "1",
    },
    body: JSON.stringify(body),
  });
}
const saved = async (view = "") =>
  (
    await collections(
      request(
        reader,
        undefined,
        undefined,
        "?source=favorites&page=1" + (view ? "&view=" + view : ""),
      ),
    )
  ).json();
it("shares private favorites with web, respects explicit empty views and rechecks access", async () => {
  const ctx = await fixture();
  const { listId, wishId } = ctx;
  const read = () => list(request(), ctx);
  expect((await (await read()).json()).favorite).toBe(false);
  const legacy = request();
  legacy.headers.delete("x-wishlist-favorites");
  expect(await (await list(legacy, ctx)).json()).not.toHaveProperty("favorite");
  const profile = await (
    await person(
      request(
        reader,
        undefined,
        undefined,
        "?username=" + owner.id + "&lang=en&page=1",
      ),
    )
  ).json();
  const who = {
    kind: "person",
    targetId: owner.id,
    profileRef: profile.favoriteRef,
    saved: true,
  };
  const what = { kind: "wish", targetId: wishId, listId, saved: true };
  const which = { kind: "list", targetId: listId, saved: true };
  expect(
    (
      await favorite(
        new Request("https://localhost/api/v1/favorites", { method: "POST" }),
      )
    ).status,
  ).toBe(401);
  expect((await favorite(request(unverified, which))).status).toBe(403);
  expect(
    (await favorite(request(reader, { ...who, profileRef: "stale" }))).status,
  ).toBe(404);
  expect(
    (await favorite(request(reader, { ...what, listId: "moved" }))).status,
  ).toBe(404);
  for (const item of [who, what, which, which])
    expect((await favorite(request(reader, item))).status).toBe(204);
  expect(await readFavoriteCounts(reader.id)).toEqual({
    lists: 1,
    wishes: 1,
    people: 1,
  });
  expect(await readFavoriteCounts(other.id)).toEqual({
    lists: 0,
    wishes: 0,
    people: 0,
  });
  expect((await (await read()).json()).favorite).toBe(true);
  await setFavorite(reader.id, { ...which, saved: false });
  expect(await saved()).toMatchObject({ view: "wishes" });
  expect(await saved("lists")).toMatchObject({ view: "lists", items: [] });
  expect((await (await read()).json()).favorite).toBe(false);
  await prisma.wishlist.update({
    where: { id: listId },
    data: { visibility: "PRIVATE" },
  });
  expect((await favorite(request(reader, what))).status).toBe(404);
  expect((await wish(request(), ctx)).status).toBe(404);
  expect(await saved()).toMatchObject({
    counts: { lists: 0, wishes: 0, people: 0 },
  });
  await prisma.wishlist.update({
    where: { id: listId },
    data: { visibility: "PUBLIC" },
  });
  expect(await saved()).toMatchObject({
    counts: { lists: 0, wishes: 1, people: 1 },
  });
  for (const item of [who, what])
    expect(
      (await favorite(request(reader, { ...item, saved: false }))).status,
    ).toBe(204);
});
it("keeps the original booking separate from saving, removing, canceling and competing web writes", async () => {
  const ctx = await fixture();
  const { listId, wishId } = ctx;
  const item = { kind: "wish", listId, targetId: wishId, saved: true };
  for (const user of [reader, other])
    expect((await favorite(request(user, item))).status).toBe(204);
  const [phone, web] = await Promise.all([
    reserve(request(reader, {}), ctx),
    reserveWish(other.id, listId, wishId).catch(() => null),
  ]);
  expect([phone.status, !!web]).toEqual(web ? [409, true] : [201, false]);
  const winner = web ? other : reader,
    loser = web ? reader : other;
  const reservationId = web?.id ?? (await phone.json()).id;
  expect(
    await prisma.reservation.count({ where: { wishId, endedAt: null } }),
  ).toBe(1);
  expect(
    await prisma.accountEmail.count({
      where: { key: "wish-reserved/" + reservationId },
    }),
  ).toBe(1);
  expect(await readFavoriteCounts(loser.id)).toMatchObject({ wishes: 0 });
  expect((await wish(request(loser), ctx)).status).toBe(404);
  expect(await (await wish(request(winner), ctx)).json()).toMatchObject({
    favorite: true,
    reservation: { state: "mine", reservationId },
  });
  expect(
    (await favorite(request(winner, { ...item, saved: false }))).status,
  ).toBe(204);
  expect(await (await reservations(request(winner))).json()).toMatchObject({
    items: [{ id: reservationId }],
  });
  expect((await favorite(request(winner, item))).status).toBe(204);
  const end = { params: Promise.resolve({ listId, wishId, reservationId }) };
  expect(
    (await cancel(request(loser, undefined, undefined, "", "DELETE"), end))
      .status,
  ).toBe(409);
  expect(
    (await cancel(request(winner, undefined, undefined, "", "DELETE"), end))
      .status,
  ).toBe(204);
  expect(await (await wish(request(winner), ctx)).json()).toMatchObject({
    favorite: true,
    reservation: { state: "available" },
  });
  expect(await readFavoriteCounts(loser.id)).toMatchObject({ wishes: 1 });
});
it("revokes only the reviewed booking and checks admin rights again on recovery", async () => {
  const ctx = await fixture();
  const { listId, wishId } = ctx;
  const { id } = await reserveWish(reader.id, listId, wishId);
  const end = (
    reservationId: string,
    user = admin,
    key: string = randomUUID(),
    wish: string = wishId,
  ) =>
    revoke(request(user, { confirmed: true }, key), {
      params: Promise.resolve({ listId, wishId: wish, reservationId }),
    });
  const detail = await (await wish(request(admin), ctx)).json();
  expect(detail.reservation).toEqual({ state: "reserved", reservationId: id });
  expect(JSON.stringify(detail)).not.toContain(reader.id);
  expect((await end(id, other)).status).toBe(404);
  expect((await end(id, admin, undefined, "wrong")).status).toBe(409);
  await cancelReservation(reader.id, listId, wishId, id);
  const next = await reserveWish(reader.id, listId, wishId, true);
  expect((await end(id)).status).toBe(409);
  const key = randomUUID();
  expect((await end(next.id, admin, key)).status).toBe(204);
  const latest = await reserveWish(admin.id, listId, wishId);
  expect((await end(next.id, admin, key)).status).toBe(204);
  expect(await (await lookup(request(admin, undefined, key))).json()).toEqual({
    kind: "revoke",
    id: next.id,
    listId,
    wishId,
  });
  expect((await end(latest.id)).status).toBe(409);
  await prisma.membership.updateMany({
    where: { wishlistId: listId, userId: admin.id },
    data: { role: "MEMBER" },
  });
  expect((await lookup(request(admin, undefined, key))).status).toBe(409);
  expect((await end(latest.id)).status).toBe(404);
  expect(
    await prisma.reservation.count({ where: { id: latest.id, endedAt: null } }),
  ).toBe(1);
});
