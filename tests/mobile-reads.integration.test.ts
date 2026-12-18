import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET as list } from "@/app/api/v1/lists/[listId]/route";
import { GET as wish } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/route";
import { GET as wishes } from "@/app/api/v1/lists/[listId]/wishes/route";
import { GET as lists } from "@/app/api/v1/lists/route";
import { GET as media } from "@/app/api/v1/media/[id]/route";
import { GET as reservations } from "@/app/api/v1/reservations/route";
import { discoverWishes } from "@/features/discovery/service/discovery";
import { readFavoriteCounts } from "@/features/favorites/service/favorites";
import { readGuestImage, readGuestWish } from "@/features/guest/service/access";
import { replaceImage } from "@/features/media/service/media";
import { mediaStorage } from "@/features/media/service/storage";
import { imageStoragePaths } from "@/features/media/variants";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { generateRandomToken, hashToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

assertTestDatabase(process.env);
const actor = () => ({ id: randomUUID(), token: generateRandomToken() });
const owner = actor(),
  member = actor(),
  other = actor(),
  admin = actor(),
  unverified = actor();
const actors = [owner, member, other, admin, unverified];
const web = generateRandomToken();
const listId = randomUUID(),
  wishId = randomUUID();
const context = <T>(params: T) => ({ params: Promise.resolve(params) });
const parent = context({ listId });
const detail = context({ listId, wishId });
const request = (token?: string, query = "") =>
  new Request("https://localhost/api/v1/test" + query, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
let imageId: string;
const art = (token?: string, query = "?w=200") =>
  media(request(token, query), context({ id: imageId }));
async function ok(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  return response.json();
}
beforeAll(async () => {
  await prisma.user.createMany({
    data: actors.map(({ id }) => ({
      id,
      username: id,
      email: id + "@example.test",
      emailVerified: id !== unverified.id,
    })),
  });
  await Promise.all(
    actors.map(({ id, token }) => createSession(token, id, prisma, "MOBILE")),
  );
  await createSession(web, owner.id);
  await prisma.wishlist.create({
    data: {
      id: listId,
      ownerId: owner.id,
      title: "Weekend",
      description: "A few ideas",
      memberships: {
        create: [
          { userId: owner.id, role: "ADMIN" },
          { userId: admin.id, role: "ADMIN" },
          { userId: member.id, role: "MEMBER" },
        ],
      },
      wishes: {
        create: {
          id: wishId,
          authorId: owner.id,
          title: "Book",
          priceMinor: 0,
          currency: "EUR",
          priority: 3,
          externalUrl: "https://example.test/shop",
        },
      },
    },
  });
  const bytes = await sharp({
    create: { width: 500, height: 300, channels: 3, background: "green" },
  })
    .png()
    .toBuffer();
  imageId = (
    await replaceImage(
      owner.id,
      { kind: "wish", listId, wishId },
      "Green cover",
      bytes,
    )
  ).id;
});
afterAll(async () => {
  const image = await prisma.media.findFirst({ where: { wishId } });
  if (image?.provider === "LOCAL") {
    await prisma.media.delete({ where: { id: image.id } });
    for (const path of imageStoragePaths(image))
      await mediaStorage.delete("LOCAL", path);
  }
  await prisma.wishlist.deleteMany({ where: { ownerId: owner.id } });
  await prisma.user.deleteMany({
    where: { id: { in: actors.map((a) => a.id) } },
  });
  await prisma.$disconnect();
});
it("distinguishes anonymous, unverified, wrong channel and missing access", async () => {
  expect((await lists(request())).status).toBe(401);
  expect((await reservations(request(unverified.token))).status).toBe(403);
  expect((await lists(request(unverified.token))).status).toBe(403);
  expect((await list(request(web), parent)).status).toBe(401);
  expect((await art("expired")).status).toBe(401);
  expect((await list(request(unverified.token), parent)).status).toBe(200);
  expect(
    (await wish(request(), context({ listId: randomUUID(), wishId }))).status,
  ).toBe(404);
  expect((await list(request(), context({ listId: "bad/id" }))).status).toBe(
    400,
  );
  for (const q of [
    "?page=1&page=2",
    "?page=0",
    "?page=10001",
    "?page=1&extra=x",
    "?other",
  ]) {
    expect((await lists(request(owner.token, q))).status).toBe(400);
  }
  expect((await art(undefined, "?w=200&w=200")).status).toBe(400);
  expect((await art(undefined, "?w=123")).status).toBe(400);
});
it("projects only readable fields, including zero prices and authorized variants", async () => {
  expect(await ok(await lists(request(admin.token)))).toEqual({
    items: [],
    page: 1,
    totalPages: 1,
    hasNextPage: false,
  });
  const mine = await ok(await lists(request(owner.token)));
  expect(mine.items[0]).toMatchObject({
    id: listId,
    canManage: true,
    availableWishCount: 1,
    previewImages: [{ id: imageId, alt: "Green cover" }],
  });
  expect(mine.items[0]).not.toHaveProperty("membership");
  expect(await ok(await list(request(), parent))).toMatchObject({
    ownerUsername: owner.id,
    access: "PUBLIC",
    canManage: false,
    description: "A few ideas",
  });
  expect(await ok(await wish(request(), detail))).toMatchObject({
    priceMinor: 0,
    currency: "EUR",
    priority: 3,
    reservation: { state: "available" },
    management: null,
  });
  const response = await art();
  expect(response.headers.get("content-type")).toBe("image/webp");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(
    await sharp(Buffer.from(await response.arrayBuffer())).metadata(),
  ).toMatchObject({ width: 200, height: 120 });
});
it("hides reserved wishes and artwork, and reveals group status only to participants", async () => {
  const guest = generateRandomToken();
  await prisma.guestLink.create({
    data: {
      wishlistId: listId,
      label: "Guest",
      tokenHash: hashToken(guest),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  await prisma.favoriteWish.create({ data: { userId: other.id, wishId } });
  const browse = async () =>
    (await discoverWishes({ owner: owner.id })).wishes.map((wish) => wish.id);
  expect(await browse()).toEqual([wishId]);
  expect((await readFavoriteCounts(other.id)).wishes).toBe(1);
  expect(await readGuestImage(listId, imageId, guest)).toBeTruthy();
  const reservation = await prisma.reservation.create({
    data: { wishId, userId: member.id },
  });
  try {
    expect(
      (await ok(await wish(request(member.token), detail))).reservation,
    ).toEqual({ state: "mine", reservationId: reservation.id });
    await prisma.reservation.update({
      where: { id: reservation.id },
      data: {
        groupEnabled: true,
        participants: {
          create: { userId: other.id, expiresAt: new Date(Date.now() + 60000) },
        },
      },
    });
    for (const person of [owner, admin]) {
      const card = (await ok(await wishes(request(person.token), parent)))
        .items[0];
      expect(card.reservation).toEqual({
        state: "reserved",
        reservationId: reservation.id,
      });
      expect(JSON.stringify(card)).not.toContain(member.id);
    }
    expect(
      (await ok(await lists(request(owner.token)))).items[0],
    ).toMatchObject({ availableWishCount: 0, previewImages: [] });
    expect(await browse()).toEqual([]);
    expect((await readFavoriteCounts(other.id)).wishes).toBe(0);
    expect(await readGuestWish(listId, wishId, guest)).toBeNull();
    expect(await readGuestImage(listId, imageId, guest)).toBeNull();
    for (const token of [undefined, other.token, unverified.token]) {
      expect((await ok(await wishes(request(token), parent))).items).toEqual(
        [],
      );
      expect((await wish(request(token), detail)).status).toBe(404);
      expect((await art(token)).status).toBe(404);
    }
    expect((await ok(await reservations(request(other.token)))).items).toEqual(
      [],
    );
    await prisma.reservationParticipant.updateMany({
      where: { reservationId: reservation.id },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
    for (const person of [other, member]) {
      expect(
        (await ok(await wish(request(person.token), detail))).reservation,
      ).toEqual({ state: "group", reservationId: reservation.id });
      expect(
        (await ok(await reservations(request(person.token)))).items,
      ).toMatchObject([
        {
          id: reservation.id,
          groupEnabled: true,
          wishlist: { id: listId },
          wish: { id: wishId },
        },
      ]);
      expect((await art(person.token)).status).toBe(200);
    }
    await prisma.reservation.update({
      where: { id: reservation.id },
      data: { endedAt: new Date() },
    });
    expect((await ok(await reservations(request(member.token)))).items).toEqual(
      [],
    );
    expect(await browse()).toEqual([wishId]);
    expect(await readGuestImage(listId, imageId, guest)).toBeTruthy();
    expect((await art()).status).toBe(200);
  } finally {
    await prisma.reservation.delete({ where: { id: reservation.id } });
  }
});
it("rechecks access during storage I/O and protects empty pages, drafts and archives", async () => {
  const update = (data: {
    visibility?: "PUBLIC" | "PRIVATE";
    publication?: "DRAFT" | "PUBLISHED";
    archivedAt?: Date | null;
  }) => prisma.wishlist.update({ where: { id: listId }, data });
  const get = mediaStorage.get;
  vi.spyOn(mediaStorage, "get").mockImplementationOnce(
    async (provider, path) => {
      const body = await get(provider, path);
      await update({ visibility: "PRIVATE" });
      return body;
    },
  );
  try {
    expect((await art()).status).toBe(404);
    expect((await wishes(request(other.token, "?page=9"), parent)).status).toBe(
      404,
    );
    expect((await list(request(member.token), parent)).status).toBe(200);
    await update({ publication: "DRAFT", visibility: "PUBLIC" });
    expect((await list(request(member.token), parent)).status).toBe(404);
    expect((await art(member.token)).status).toBe(404);
    expect(
      (await ok(await wish(request(admin.token), detail))).reservation.state,
    ).toBe("disabled");
    await update({ archivedAt: new Date() });
    expect((await list(request(owner.token), parent)).status).toBe(404);
    expect((await art(admin.token)).status).toBe(404);
  } finally {
    await update({
      archivedAt: null,
      visibility: "PUBLIC",
      publication: "PUBLISHED",
    });
  }
});
it("paginates newest first and reports the last surviving page", async () => {
  const ids = Array.from({ length: 24 }, () => randomUUID());
  await prisma.$transaction(async (tx) => {
    await tx.wishlist.createMany({
      data: ids.map((id, i) => ({
        id,
        ownerId: owner.id,
        title: "Extra",
        createdAt: new Date(Date.now() + i * 1000),
      })),
    });
    await tx.membership.createMany({
      data: ids.map((wishlistId) => ({
        wishlistId,
        userId: owner.id,
        role: "ADMIN",
      })),
    });
  });
  const first = await ok(await lists(request(owner.token)));
  expect(first.items).toHaveLength(24);
  expect(first.items[0].id).toBe(ids.at(-1));
  expect(first).toMatchObject({ hasNextPage: true, totalPages: 2 });
  expect(
    (await ok(await lists(request(owner.token, "?page=2")))).items[0].id,
  ).toBe(listId);
  await prisma.wishlist.deleteMany({ where: { id: { in: ids } } });
  expect(await ok(await lists(request(owner.token, "?page=2")))).toEqual({
    items: [],
    page: 2,
    totalPages: 1,
    hasNextPage: false,
  });
});

it("drops a former reserver’s detail, image and reservation when private access is lost", async () => {
  const record = await prisma.reservation.create({
    data: { wishId, userId: other.id },
  });
  try {
    expect((await wish(request(other.token), detail)).status).toBe(200);
    expect((await art(other.token)).status).toBe(200);
    await prisma.wishlist.update({
      where: { id: listId },
      data: { visibility: "PRIVATE" },
    });
    expect((await wish(request(other.token), detail)).status).toBe(404);
    expect((await art(other.token)).status).toBe(404);
    expect((await ok(await reservations(request(other.token)))).items).toEqual(
      [],
    );
    await prisma.wishlist.update({
      where: { id: listId },
      data: { visibility: "PUBLIC" },
    });
    expect(
      (await ok(await wish(request(other.token), detail))).reservation,
    ).toEqual({ state: "available" });
    expect((await ok(await reservations(request(other.token)))).items).toEqual(
      [],
    );
  } finally {
    await prisma.reservation.delete({ where: { id: record.id } });
    await prisma.wishlist.update({
      where: { id: listId },
      data: { visibility: "PUBLIC" },
    });
  }
});
