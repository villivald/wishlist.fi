import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  GET,
  POST,
} from "@/app/api/v1/lists/[listId]/wishes/[wishId]/manage/route";
import { GET as wishes } from "@/app/api/v1/lists/[listId]/wishes/route";
import { readableImage } from "@/features/media/service/media";
import { mediaStorage } from "@/features/media/service/storage";
import { imageStoragePaths } from "@/features/media/variants";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { wishReview } from "@/mobile-api/v1/wish-actions";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
vi.mock("@/i18n/server-navigation", () => ({ revalidatePath: vi.fn() }));
assertTestDatabase(process.env);
const actor = () => ({ id: randomUUID(), token: generateRandomToken() });
const owner = actor(),
  admin = actor(),
  member = actor();
const actors = [owner, admin, member];
const ids = actors.map((person) => person.id);
const images = new Set<string>();
async function list(user = owner) {
  const row = await prisma.wishlist.create({
    data: {
      title: "Test",
      ownerId: user.id,
      memberships: {
        create: actors.map((person) => ({
          userId: person.id,
          role: person === member && person !== user ? "MEMBER" : "ADMIN",
        })),
      },
    },
  });
  return row.id;
}
beforeAll(async () => {
  for (const person of actors) {
    await prisma.user.create({
      data: {
        id: person.id,
        username: person.id,
        email: person.id + "@example.test",
        emailVerified: true,
        postingRulesVersion: 1,
        postingRulesAcceptedAt: new Date(),
      },
    });
    await createSession(person.token, person.id, prisma, "MOBILE");
  }
});
afterAll(async () => {
  await prisma.wishlist.deleteMany({ where: { ownerId: { in: ids } } });
  for (const image of await prisma.media.findMany({
    where: { id: { in: [...images] } },
  })) {
    if (image.provider === "LOCAL") {
      await prisma.media.delete({ where: { id: image.id } });
      for (const path of imageStoragePaths(image))
        await mediaStorage.delete("LOCAL", path);
    }
  }
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});
const request = (as = admin, query = "", body?: unknown) =>
  new Request(`https://localhost/api/v1/test${query}`, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${as.token}`,
      ...(body && !(body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
async function fixture() {
  const listId = await list();
  const { id: wishId } = await prisma.wish.create({
    data: {
      title: "Tea",
      priceMinor: 0,
      currency: "GBP",
      priority: 3,
      authorId: owner.id,
      wishlistId: listId,
    },
  });
  const context = { params: Promise.resolve({ listId, wishId }) };
  const get = (mode = "manage", as = admin) =>
    GET(request(as, `?mode=${mode}`), context);
  async function review(mode = "manage", as = admin) {
    const response = await get(mode, as);
    expect(response.status).toBe(200);
    return wishReview.parse(await response.json());
  }
  const post = async (input: unknown, as = admin) =>
    POST(request(as, "", input), context);
  const saved = () =>
    prisma.wish.findUniqueOrThrow({
      where: { id: wishId },
      include: { image: true },
    });
  const reserve = () =>
    prisma.reservation.create({ data: { wishId, userId: member.id } });
  const active = () =>
    prisma.reservation.count({ where: { wishId, endedAt: null } });
  const page = async (query: string, as = admin) =>
    wishes(request(as, "?" + query), context);
  return { listId, wishId, get, review, post, saved, reserve, active, page };
}
it("edits another admin's wish once, keeps zero and author, and rejects stale or unauthorized changes", async () => {
  const f = await fixture();
  expect((await f.get("manage", member)).status).toBe(404);
  await f.reserve();
  const { fields, version } = await f.review();
  expect(fields).toMatchObject({
    currency: "GBP",
    price: "0.00",
    priority: "3",
  });
  const edit = {
    ...fields,
    version,
    action: "save",
    photoAction: "keep",
    confirmed: false,
    price: "4,20",
    title: "Book",
  };
  expect(
    (await f.post({ ...edit, externalUrl: "https://user:pass@example.com/" }))
      .status,
  ).toBe(400);
  expect((await f.post({ ...edit, hidden: true })).status).toBe(400);
  expect((await f.post(edit, member)).status).toBe(404);
  const responses = await Promise.all([f.post(edit), f.post(edit)]);
  expect(responses.map((r) => r.status).sort()).toEqual([204, 409]);
  expect(await f.saved()).toMatchObject({
    title: "Book",
    authorId: owner.id,
    priceMinor: 420,
    currency: "GBP",
  });
  expect(await f.active()).toBe(1);
  const latest = await f.review();
  expect(
    (
      await f.post({
        ...edit,
        version: latest.version,
        price: "",
        priority: "",
        hidden: true,
        confirmed: true,
      })
    ).status,
  ).toBe(204);
  expect(await f.saved()).toMatchObject({
    priceMinor: null,
    currency: null,
    priority: null,
    hidden: true,
  });
  expect(await f.active()).toBe(0);
  const fresh = await f.review();
  await prisma.membership.updateMany({
    where: { wishlistId: f.listId, userId: admin.id },
    data: { role: "MEMBER" },
  });
  expect(
    (
      await f.post({
        action: "delete",
        confirmed: true,
        version: fresh.version,
      })
    ).status,
  ).toBe(404);
});
it("sorts and filters before paging, restricts fulfillment and checks the exact active reservation", async () => {
  const f = await fixture();
  await prisma.wish.createMany({
    data: Array.from({ length: 26 }, (_, n) => ({
      title: `Book ${n}`,
      wishlistId: f.listId,
      authorId: owner.id,
    })),
  });
  const initial = await f.review();
  await f.reserve();
  const fulfill = {
    action: "fulfill",
    confirmed: true,
    version: initial.version,
  };
  expect((await f.post(fulfill)).status).toBe(409);
  expect((await (await f.page("sort=title")).json()).items[0].title).toBe(
    "Book 0",
  );
  expect((await (await f.page("sort=priority")).json()).items[0].id).toBe(
    f.wishId,
  );
  expect(
    (await (await f.page("page=1&sort=newest&reserved=1")).json()).items,
  ).toHaveLength(1);
  expect((await f.page("sort=invalid")).status).toBe(400);
  expect(
    (await f.post({ ...fulfill, version: (await f.review()).version })).status,
  ).toBe(204);
  expect(await f.active()).toBe(0);
  expect((await f.page("fulfilled=1", member)).status).toBe(404);
  expect(
    (await f.page("sort=oldest", member)).headers.has("X-Wishlist-Fulfilled"),
  ).toBe(false);
  expect(
    (await f.page("sort=oldest")).headers.get("X-Wishlist-Fulfilled"),
  ).toBe("1");
  expect(
    (await (await f.page("fulfilled=1")).json()).items[0].management.fulfilled,
  ).toBe(true);
  for (const action of ["hide", "reopen", "unhide"]) {
    expect(
      (
        await f.post({
          action,
          confirmed: true,
          version: (await f.review()).version,
        })
      ).status,
    ).toBe(204);
    if (action === "reopen")
      expect((await f.get("copy", member)).status).toBe(404);
  }
  expect(await f.active()).toBe(0);
  expect((await f.get("copy", member)).status).toBe(200);
});
it("keeps batch copies independent, rejects changed audiences and blocks reserved moves", async () => {
  const f = await fixture();
  const first = await list(admin),
    second = await list(admin),
    managed = await list(owner);
  const review = await f.review("copy");
  expect(review.destinations.map((d) => d.id)).not.toContain(managed);
  const copy = {
    action: "copy",
    version: review.version,
    confirmed: true,
    requestId: randomUUID(),
    destinations: [
      [first, "PUBLIC"],
      [second, "PUBLIC"],
    ],
  };
  expect(
    (
      await f.post({
        ...copy,
        destinations: [
          [first, "PUBLIC"],
          [first, "PUBLIC"],
        ],
      })
    ).status,
  ).toBe(409);
  await prisma.wishlist.update({
    where: { id: second },
    data: { publication: "DRAFT" },
  });
  expect((await f.post(copy)).status).toBe(409);
  expect(await prisma.wish.count({ where: { wishlistId: first } })).toBe(0);
  copy.destinations[1][1] = "HIDDEN";
  const result = await f.post(copy);
  expect(result.status).toBe(200);
  expect(await (await f.post(copy)).json()).toEqual(await result.json());
  expect(
    await prisma.wish.count({ where: { wishlistId: { in: [first, second] } } }),
  ).toBe(2);
  await f.reserve();
  const move = {
    action: "move",
    confirmed: true,
    version: (await f.review("move")).version,
    destinations: [[managed, "PUBLIC"]],
  };
  expect((await f.post(move)).status).toBe(409);
  await prisma.reservation.updateMany({
    where: { wishId: f.wishId },
    data: { endedAt: new Date() },
  });
  expect((await f.post(move)).status).toBe(409);
  expect(
    (await f.post({ ...move, version: (await f.review("move")).version }))
      .status,
  ).toBe(200);
  expect((await f.saved()).wishlistId).toBe(managed);
  expect((await f.get()).status).toBe(404);
});
it("protects image changes, independent copies, favorites and confirmed deletion", async () => {
  const f = await fixture();
  const bytes = await sharp({
    create: { width: 320, height: 240, channels: 3, background: "coral" },
  })
    .png()
    .toBuffer();
  async function photo(valid: boolean) {
    const { version, fields } = await f.review();
    const form = new FormData();
    form.set(
      "image",
      new Blob([valid ? new Uint8Array(bytes) : "invalid"]),
      "wish.png",
    );
    form.set("alt", "");
    form.set(
      "wish",
      JSON.stringify({
        ...fields,
        version,
        action: "save",
        confirmed: false,
        photoAction: "replace",
      }),
    );
    return f.post(form);
  }
  expect((await photo(true)).status).toBe(204);
  const image = (await f.saved()).image!;
  images.add(image.id);
  expect(image.alt).toBe("Tea");
  expect((await photo(false)).status).toBe(400);
  expect((await f.saved()).image?.id).toBe(image.id);
  const dest = await list(admin);
  const copy = await f.post({
    action: "copy",
    version: (await f.review("copy")).version,
    confirmed: true,
    requestId: randomUUID(),
    destinations: [[dest, "PUBLIC"]],
  });
  expect(copy.status).toBe(200);
  const copied = await prisma.wish.findFirstOrThrow({
    where: { wishlistId: dest },
    include: { image: true },
  });
  images.add(copied.image!.id);
  expect(copied.image!.id).not.toBe(image.id);
  const before = await f.review();
  expect(
    (
      await f.post({
        ...before.fields,
        version: before.version,
        action: "save",
        confirmed: false,
        photoAction: "remove",
      })
    ).status,
  ).toBe(204);
  expect(await readableImage(image.id, owner.id)).toBeNull();
  expect(await readableImage(copied.image!.id, admin.id)).toBeTruthy();
  await f.reserve();
  await prisma.favoriteWish.create({
    data: { userId: owner.id, wishId: f.wishId },
  });
  const remove = { action: "delete", version: (await f.review()).version };
  expect((await f.post(remove)).status).toBe(400);
  expect((await f.post({ ...remove, confirmed: true })).status).toBe(204);
  expect(await f.active()).toBe(0);
  expect(await prisma.favoriteWish.count({ where: { wishId: f.wishId } })).toBe(
    0,
  );
});
