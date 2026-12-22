import "./isolated-source-limits";
import jsQR from "jsqr";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { POST as webGuest } from "@/app/api/guest/route";
import { POST as guest } from "@/app/api/v1/guest/route";
import {
  GET as links,
  POST as manage,
} from "@/app/api/v1/lists/[listId]/guest-links/route";
import { POST as card } from "@/app/api/v1/lists/[listId]/sharing-card/route";
import { readGuestList } from "@/features/guest/service/access";
import { replaceImage } from "@/features/media/service/media";
import { mediaStorage } from "@/features/media/service/storage";
import { imageStoragePaths } from "@/features/media/variants";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import {
  createdLink,
  guestPage,
  guestSession,
} from "@/mobile-api/v1/guest-contracts";
import { guestListPath } from "@/paths";
import { generateRandomToken, hashToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
vi.mock("@/i18n/server-navigation", () => ({ revalidatePath: vi.fn() }));
assertTestDatabase(process.env);
const actor = () => ({ id: randomUUID(), token: generateRandomToken() });
const owner = actor(),
  admin = actor(),
  reader = actor(),
  unverified = actor();
const users = [owner, admin, reader, unverified];
const ids = users.map((u) => u.id);
beforeAll(async () => {
  await prisma.user.createMany({
    data: ids.map((id) => ({
      id,
      email: id + "@example.test",
      username: id,
      emailVerified: id !== unverified.id,
      postingRulesVersion: 1,
      postingRulesAcceptedAt: new Date(),
    })),
  });
  for (const user of users)
    await createSession(user.token, user.id, prisma, "MOBILE");
  await prisma.premiumGrant.create({
    data: {
      userId: owner.id,
      startsAt: new Date(Date.now() - 10000),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
});
afterAll(async () => {
  const images = await prisma.media.findMany({
    where: { wish: { wishlist: { ownerId: { in: ids } } }, provider: "LOCAL" },
  });
  for (const image of images) {
    await prisma.media.delete({ where: { id: image.id } });
    for (const path of imageStoragePaths(image))
      await mediaStorage.delete("LOCAL", path);
  }
  await prisma.wishlist.deleteMany({ where: { ownerId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});
function request(body?: unknown, user?: typeof owner, query = "") {
  return new Request("https://localhost/api/v1/test" + query, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(user && { authorization: "Bearer " + user.token }),
    },
    body: JSON.stringify(body),
  });
}
const view = (input: unknown) => guest(request(input));
const create = {
  action: "create",
  label: "Family",
  days: 7,
  confirmed: true,
  hidden: false,
};
const title = "June";
async function fixture() {
  const listId = randomUUID(),
    wishId = randomUUID();
  const ctx = { params: Promise.resolve({ listId }) };
  await prisma.wishlist.create({
    data: {
      id: listId,
      title,
      theme: "botanical",
      ownerId: owner.id,
      visibility: "PRIVATE",
      memberships: {
        create: [owner, admin].map((user) => ({
          role: "ADMIN",
          userId: user.id,
        })),
      },
      wishes: {
        create: [
          {
            id: wishId,
            authorId: owner.id,
            title: "Book",
            externalUrl: "https://example.test/shop",
          },
          { title: "Hidden", hidden: true, authorId: owner.id },
          { title: "Done", fulfilledAt: new Date(), authorId: owner.id },
        ],
      },
    },
  });
  const post = (body: unknown, user = admin) =>
    manage(request(body, user), ctx);
  const get = (user = owner, query = "") =>
    links(request(undefined, user, query), ctx);
  const mint = async () => {
    const response = await post(create);
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toContain("no-store");
    return createdLink.parse(await response.json());
  };
  const access = async () => {
    const link = await mint();
    const response = await view({ action: "open", token: link.token });
    expect(response.status).toBe(200);
    const scope = guestSession.parse(await response.json());
    expect(scope.listId).toBe(listId);
    expect(scope.credential).not.toBe(link.token);
    return { link, scope: { listId, credential: scope.credential } };
  };
  const update = (data: {
    publication?: "DRAFT" | "PUBLISHED";
    ownerId?: string;
    archivedAt?: Date;
  }) => prisma.wishlist.update({ where: { id: listId }, data });
  return { listId, wishId, ctx, get, post, access, mint, update };
}
it("validates consent, verified admin, visibility, label and lifetime and only shows the original once", async () => {
  const { listId, get, post, mint, update } = await fixture();
  expect((await get(reader)).status).toBe(404);
  expect((await post(create, reader)).status).toBe(409);
  expect((await post(create, unverified)).status).toBe(403);
  for (const invalid of [
    { confirmed: false },
    { days: 0 },
    { days: 31 },
    { label: " " },
    { label: "A".repeat(81) },
  ])
    expect((await post({ ...create, ...invalid })).status).toBe(400);
  await update({ publication: "DRAFT" });
  expect((await post(create)).status).toBe(409);
  const hidden = createdLink.parse(
    await (await post({ ...create, hidden: true })).json(),
  );
  expect((await view({ action: "open", token: hidden.token })).status).toBe(
    404,
  );
  await update({ publication: "PUBLISHED" });
  const link = await mint();
  expect(await readGuestList(listId, link.token)).toMatchObject({ title });
  const result = await (await get()).json();
  expect(result.items).toHaveLength(2);
  expect(JSON.stringify(result)).not.toContain(link.token);
  expect(JSON.stringify(result)).not.toContain(hashToken(link.token));
  expect((await get(owner, "?page=0")).status).toBe(400);
});
it("accepts a mobile link in the website exchange but never the temporary mobile pass", async () => {
  const { access, listId, post } = await fixture();
  const { link, scope } = await access();
  const url = new URL("/api/guest", process.env.APP_URL);
  const exchange = (body: string) =>
    webGuest(
      new Request(url, {
        method: "POST",
        headers: { origin: url.origin },
        body,
      }),
    );
  const response = await exchange(link.token);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ destination: guestListPath(listId) });
  expect(response.headers.has("set-cookie")).toBe(true);
  expect((await exchange(scope.credential)).status).toBe(404);
  expect(
    (await post({ action: "revoke", confirmed: true, id: link.id })).status,
  ).toBe(204);
  expect((await exchange(link.token)).status).toBe(404);
});
it("never combines guest and account access and removes newly unavailable wishes and their images", async () => {
  const { access, listId, wishId, update } = await fixture();
  const { link, scope } = await access();
  const picture = await replaceImage(
    owner.id,
    { kind: "wish", listId, wishId },
    "Green cover",
    await sharp({
      create: { width: 500, height: 300, channels: 3, background: "green" },
    })
      .png()
      .toBuffer(),
  );
  const page = { action: "list", ...scope, page: 1 };
  const detail = { action: "wish", ...scope, wishId };
  const image = { action: "image", ...scope, imageId: picture.id, width: 200 };
  const data = guestPage.parse(await (await view(page)).json());
  expect(data.items.map((item) => item.id)).toEqual([wishId]);
  expect(JSON.stringify(data)).not.toContain(owner.id);
  expect((await guest(request(page, owner))).status).toBe(400);
  expect((await view({ ...page, listId: randomUUID() })).status).toBe(404);
  expect((await view({ ...page, credential: link.token })).status).toBe(404);
  expect((await view({ ...page, page: 0 })).status).toBe(400);
  expect((await (await view(detail)).json()).externalUrl).toBe(
    "https://example.test/shop",
  );
  const response = await view(image);
  expect(response.headers.get("content-type")).toBe("image/webp");
  expect(response.headers.get("cache-control")).toContain("no-store");
  await response.arrayBuffer();
  const reservation = await prisma.reservation.create({
    data: { wishId, userId: admin.id },
  });
  expect((await (await view(page)).json()).items).toHaveLength(0);
  for (const input of [image, detail])
    expect((await view(input)).status).toBe(404);
  await prisma.reservation.update({
    where: { id: reservation.id },
    data: { endedAt: new Date() },
  });
  await update({ publication: "DRAFT" });
  for (const input of [page, image, detail])
    expect((await view(input)).status).toBe(404);
  await update({ publication: "PUBLISHED" });
  expect((await view(detail)).status).toBe(200);
  await update({ archivedAt: new Date() });
  expect((await view(page)).status).toBe(404);
});
it("retains independent links after a change of owner but checks expiry and revocation on every read", async () => {
  const { access, post, update } = await fixture();
  const other = await fixture();
  const first = await access(),
    second = await access();
  const page = { action: "list", ...first.scope, page: 1 };
  const revoke = { action: "revoke", confirmed: true, id: first.link.id };
  await other.post(revoke);
  expect((await view(page)).status).toBe(200);
  await update({ ownerId: admin.id });
  expect((await post(create)).status).toBe(403);
  expect((await view(page)).status).toBe(200);
  expect((await post(revoke)).status).toBe(204);
  expect((await view(page)).status).toBe(404);
  expect((await view({ ...page, ...second.scope })).status).toBe(200);
  await prisma.guestLink.update({
    where: { id: second.link.id },
    data: {
      createdAt: new Date(Date.now() - 86400000),
      expiresAt: new Date(Date.now() - 5000),
    },
  });
  expect((await view({ ...page, ...second.scope })).status).toBe(404);
});
it("generates an ordinary localized QR only for a currently eligible list and manager", async () => {
  const { listId, ctx, update } = await fixture();
  const input = { locale: "fi", title, access: "PRIVATE", sample: false };
  const render = (user = admin, body = input) => card(request(body, user), ctx);
  expect((await render(reader)).status).toBe(404);
  expect((await render(admin, { ...input, title: "old" })).status).toBe(404);
  expect((await render(admin, { ...input, sample: true })).status).toBe(400);
  const response = await render();
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(response.headers.get("cache-control")).toContain("no-store");
  const { data, info } = await sharp(Buffer.from(await response.arrayBuffer()))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([1200, 800]);
  expect(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data).toBe(
    `https://127.0.0.1:3018/fi/lists/${listId}`,
  );
  await update({ publication: "DRAFT" });
  expect((await render()).status).toBe(404);
  await update({ publication: "PUBLISHED", ownerId: admin.id });
  expect((await render()).status).toBe(404);
});
it("withholds the generated card if the manager loses access during rendering", async () => {
  const { listId, ctx } = await fixture();
  const renderer =
    await import("@/features/premium/service/render-sharing-card");
  const render = vi
    .spyOn(renderer, "renderSharingCard")
    .mockImplementationOnce(async () => {
      await prisma.membership.deleteMany({
        where: { wishlistId: listId, userId: admin.id },
      });
      return Buffer.from("private card");
    });
  try {
    const response = await card(
      request({ locale: "en", title, access: "PRIVATE", sample: false }, admin),
      ctx,
    );
    expect(render).toHaveBeenCalledOnce();
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("private card");
  } finally {
    render.mockRestore();
  }
});
