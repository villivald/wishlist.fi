import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { DELETE as cancel } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/reservations/[reservationId]/route";
import { POST as reserve } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/reservations/route";
import { POST as addWish } from "@/app/api/v1/lists/[listId]/wishes/route";
import { POST as addList } from "@/app/api/v1/lists/route";
import { POST as suggest } from "@/app/api/v1/media/suggestion/route";
import { GET as lookup } from "@/app/api/v1/operations/current/route";
import {
  GET as getRules,
  POST as accept,
} from "@/app/api/v1/posting-rules/route";
import { suggestRemoteImage } from "@/features/media/service/remote-image";
import { RemoteResourceError } from "@/features/media/service/remote-resource";
import { mediaStorage } from "@/features/media/service/storage";
import { imageStoragePaths } from "@/features/media/variants";
import { acceptRules } from "@/features/moderation/service/posting";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { generateRandomToken } from "@/utils/crypto";
import { createApi } from "../apps/mobile/src/auth/api";
import { saves, type SaveState } from "../apps/mobile/src/records/saves";
import { assertTestDatabase } from "../e2e/environment";
vi.mock("@/i18n/server-navigation", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/media/service/remote-image", () => ({
  suggestRemoteImage: vi.fn(async () => null),
}));
assertTestDatabase(process.env);
const actor = () => ({ id: randomUUID(), token: generateRandomToken() });
const owner = actor(),
  reader = actor(),
  unverified = actor(),
  actors = [owner, reader, unverified];
beforeAll(async () => {
  await prisma.user.createMany({
    data: actors.map(({ id }) => ({
      id,
      username: id,
      email: id + "@example.test",
      postingRulesVersion: 1,
      postingRulesAcceptedAt: new Date(),
      emailVerified: id !== unverified.id,
    })),
  });
  await Promise.all(
    actors.map(({ id, token }) => createSession(token, id, prisma, "MOBILE")),
  );
});
afterAll(async () => {
  for (const image of await prisma.media.findMany({
    where: { wish: { authorId: owner.id } },
  })) {
    if (image.provider === "LOCAL") {
      await prisma.media.delete({ where: { id: image.id } });
      for (const path of imageStoragePaths(image))
        await mediaStorage.delete("LOCAL", path);
    }
  }
  await prisma.wishlist.deleteMany({ where: { ownerId: owner.id } });
  await prisma.user.deleteMany({
    where: { id: { in: actors.map((a) => a.id) } },
  });
  await prisma.$disconnect();
});
const list = {
  title: "Summer",
  description: "",
  access: "PUBLIC",
  reservationsEnabled: true,
};
const ctx = <T>(params: T) => ({ params: Promise.resolve(params) });
function req(
  data?: unknown,
  key: string = randomUUID(),
  user = owner,
  method = "POST",
) {
  const form = data instanceof FormData;
  return new Request("https://localhost/api/v1/test", {
    method,
    headers: {
      authorization: `Bearer ${user.token}`,
      "idempotency-key": key,
      ...(!form && { "content-type": "application/json" }),
    },
    body: form ? data : JSON.stringify(data),
  });
}
const check = (key: string, user = owner) =>
  lookup(req(undefined, key, user, "GET"));
async function created(response: Response) {
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toContain("no-store");
  const result = await response.json();
  expect(result).toEqual({ id: expect.any(String) });
  return result.id as string;
}
it("requires explicit versioned consent and shares it only with the same account", async () => {
  const person = actor();
  await prisma.user.create({
    data: {
      id: person.id,
      email: person.id + "@example.test",
      username: person.id,
      emailVerified: true,
    },
  });
  try {
    const session = await createSession(
      person.token,
      person.id,
      prisma,
      "MOBILE",
    );
    const status = async () =>
      (await getRules(req(undefined, undefined, person, "GET"))).json();
    const ok = { version: 1, accept: true };
    const agree = () => accept(req(ok, undefined, person));
    const stamp = async () =>
      (await prisma.user.findUniqueOrThrow({ where: { id: person.id } }))
        .postingRulesAcceptedAt;
    expect(await status()).toEqual({ version: 1, accepted: false });
    expect(await acceptRules(person.id, session.id, "WEB", ok)).toBe(false);
    expect(await acceptRules(reader.id, session.id, "MOBILE", ok)).toBe(false);
    expect((await accept(req(ok, undefined, unverified))).status).toBe(403);
    for (const body of [
      { ...ok, accept: false },
      { ...ok, version: 0 },
      { ...ok, userId: reader.id },
    ]) {
      expect((await accept(req(body, undefined, person))).status).toBe(400);
    }
    expect(await stamp()).toBeNull();
    const denied = await addList(req(list, undefined, person));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({
      error: { code: "rules_required" },
    });
    expect((await agree()).status).toBe(204);
    const first = await stamp();
    expect(first).toBeInstanceOf(Date);
    expect((await agree()).status).toBe(204);
    expect(await stamp()).toEqual(first);
    expect(await status()).toEqual({ version: 1, accepted: true });
    const rejected = await addList(
      req({ ...list, title: "Tapan sinut" }, undefined, person),
    );
    expect(rejected.status).toBe(422);
    expect(await rejected.json()).toMatchObject({
      error: { code: "text_rejected" },
    });
    expect(await prisma.wishlist.count({ where: { ownerId: person.id } })).toBe(
      0,
    );
    await created(await addList(req(list, undefined, person)));
  } finally {
    await prisma.wishlist.deleteMany({ where: { ownerId: person.id } });
    await prisma.user.delete({ where: { id: person.id } });
  }
});
it("requires a verified account, a random key and explicit audience and respects Premium", async () => {
  expect((await addList(req(list, ""))).status).toBe(400);
  expect((await addList(req(list, undefined, unverified))).status).toBe(403);
  expect((await addList(req({ ...list, access: undefined }))).status).toBe(400);
  expect((await addList(req({ ...list, access: "PRIVATE" }))).status).toBe(403);
});
it("commits once for simultaneous requests and scopes lookup by user, access and expiry", async () => {
  const key = randomUUID();
  const save = () => addList(req({ ...list, access: "HIDDEN" }, key));
  const [id, again] = await Promise.all([
    save().then(created),
    save().then(created),
  ]);
  expect(again).toBe(id);
  expect(
    await prisma.wishlist.count({
      where: { ownerId: owner.id, publication: "DRAFT" },
    }),
  ).toBe(1);
  expect(await (await check(key)).json()).toEqual({
    id,
    listId: id,
    wishId: null,
    kind: "list",
  });
  expect((await check(key, reader)).status).toBe(404);
  expect((await addList(req(list, key))).status).toBe(409);
  await prisma.mobileOperation.updateMany({
    where: { key, userId: owner.id },
    data: { expiresAt: new Date(0) },
  });
  expect((await save()).status).toBe(409);
  expect((await check(key)).status).toBe(409);
});
it("validates fields and permissions, preserves zero and rechecks access on recovery", async () => {
  const listId = await created(await addList(req(list)));
  const parent = ctx({ listId });
  const wish = { title: "Tulips", price: "0,00", currency: "EUR" };
  const key = randomUUID();
  expect((await addWish(req(wish, undefined, reader), parent)).status).toBe(
    404,
  );
  expect((await addWish(req({ ...wish, price: "-1" }), parent)).status).toBe(
    400,
  );
  expect((await addWish(req({ ...wish, extra: true }), parent)).status).toBe(
    400,
  );
  const id = await created(await addWish(req(wish, key), parent));
  expect(
    await created(await addWish(req({ ...wish, price: "0.00" }, key), parent)),
  ).toBe(id);
  expect(await prisma.wish.findUnique({ where: { id } })).toMatchObject({
    priceMinor: 0,
    currency: "EUR",
  });
  const suggestion = { listId, url: "https://example.test/shop" };
  expect((await suggest(req(suggestion, undefined, reader))).status).toBe(404);
  expect((await suggest(req(suggestion))).status).toBe(204);
  await prisma.wishlist.update({
    where: { id: listId },
    data: { archivedAt: new Date() },
  });
  expect((await check(key)).status).toBe(409);
  expect((await addWish(req(wish, key), parent)).status).toBe(409);
});
it("binds a photo and alt text to the save and rejects competing attachments", async () => {
  const listId = await created(await addList(req(list))),
    key = randomUUID();
  const bytes = await sharp({
    create: { width: 320, height: 320, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  const data = new FormData();
  data.set("wish", JSON.stringify({ title: "Blue" }));
  data.set("alt", "Square");
  data.set("image", new Blob([new Uint8Array(bytes)]), "blue.png");
  const save = () => addWish(req(data, key), ctx({ listId }));
  const id = await created(await save());
  expect(await created(await save())).toBe(id);
  expect(await prisma.media.findFirst({ where: { wishId: id } })).toMatchObject(
    { alt: "Square" },
  );
  data.set("alt", "Another");
  expect((await save()).status).toBe(409);
  data.set("alt", "Square");
  data.set("image", new Blob(["other"]), "new.png");
  expect((await save()).status).toBe(409);
  data.append("alt", "Duplicate");
  expect((await save()).status).toBe(400);
});
it("lets a blocked device release a commitment but rejects a new reservation", async () => {
  const listId = await created(await addList(req(list)));
  const wishId = await created(
    await addWish(req({ title: "Gift" }), ctx({ listId })),
  );
  const target = { listId, wishId };
  const book = () => reserve(req({}, randomUUID(), reader), ctx(target));
  const { id: reservationId } = await prisma.reservation.create({
    data: { wishId, userId: reader.id },
  });
  const block = await prisma.accountBlock.create({
    data: {
      blockerId: owner.id,
      blockedId: reader.id,
      sourceHash: "b".repeat(64),
    },
  });
  try {
    expect(
      (
        await cancel(
          req(undefined, randomUUID(), reader, "DELETE"),
          ctx({ ...target, reservationId }),
        )
      ).status,
    ).toBe(204);
    expect((await book()).status).toBe(409);
    expect(
      await prisma.reservation.count({ where: { wishId, endedAt: null } }),
    ).toBe(0);
  } finally {
    await prisma.accountBlock.delete({ where: { id: block.id } });
  }
});

it("reserves once with one owner email and never cancels a replacement or group", async () => {
  const listId = await created(await addList(req(list)));
  const wishId = await created(
    await addWish(req({ title: "Book" }), ctx({ listId })),
  );
  const target = { listId, wishId };
  const key = randomUUID(),
    cancelKey = randomUUID();
  const book = () => reserve(req({}, key, reader), ctx(target));
  const [reservationId, second] = await Promise.all([
    book().then(created),
    book().then(created),
  ]);
  expect(second).toBe(reservationId);
  const notices = () =>
    prisma.accountEmail.count({ where: { userId: owner.id } });
  expect(await notices()).toBe(1);
  expect((await reserve(req({}), ctx(target))).status).toBe(409);
  const release = () =>
    cancel(
      req(undefined, cancelKey, reader, "DELETE"),
      ctx({ ...target, reservationId }),
    );
  expect((await release()).status).toBe(204);
  expect((await book()).status).toBe(409);
  expect((await release()).status).toBe(204);
  expect((await check(cancelKey, reader)).status).toBe(200);
  const replacement = await created(await reserve(req({}), ctx(target)));
  expect(await notices()).toBe(1);
  // The replacement hides the wish from the original reader.
  expect((await release()).status).toBe(409);
  expect((await check(cancelKey, reader)).status).toBe(409);
  expect(
    await prisma.reservation.findUnique({ where: { id: replacement } }),
  ).toMatchObject({ endedAt: null });
  await prisma.reservation.update({
    where: { id: replacement },
    data: { groupEnabled: true },
  });
  expect(
    (
      await cancel(
        req(undefined, undefined, owner, "DELETE"),
        ctx({ ...target, reservationId: replacement }),
      )
    ).status,
  ).toBe(409);
});
it("checks a committed reservation after dropping the actual HTTP reply", async () => {
  const listId = await created(await addList(req(list)));
  const wishId = await created(
    await addWish(req({ title: "Lost reply" }), ctx({ listId })),
  );
  const origin = "https://local.test";
  const key = randomUUID();
  const api = createApi(origin, async (url, options) => {
    const request = new Request(url, options);
    if (request.method === "POST") {
      const response = await reserve(request, ctx({ listId, wishId }));
      if (response.status !== 201) return response;
      throw new Error("Dropped after commit");
    }
    return lookup(request);
  });
  const states: SaveState[] = [];
  const client = {
    change: (
      input: Parameters<typeof api.change>[0],
      key: string,
      signal: AbortSignal,
    ) => api.change(input, key, reader.token, signal),
    lookup: (key: string, signal: AbortSignal) =>
      api.lookup(key, reader.token, signal),
    records: vi.fn(),
  };
  const controller = saves(
    origin,
    reader.id,
    client,
    { load: () => null, save: vi.fn(), clear: vi.fn() },
    () => key,
    (state) => states.push(state),
  );
  await controller.submit({ kind: "reserve", listId, wishId });
  expect(states.map((item) => item.status)).toEqual([
    "saving",
    "checking",
    "saved",
  ]);
  const active = await prisma.reservation.findMany({
    where: { wishId, endedAt: null },
  });
  expect(active).toHaveLength(1);
  expect(states.at(-1)).toMatchObject({
    receipt: { kind: "reserve", id: active[0].id, wishId, listId },
  });
  const repeat = (id: string) =>
    reserve(req({}, key, reader), ctx({ listId, wishId: id }));
  expect(await created(await repeat(wishId))).toBe(active[0].id);
  const other = await created(
    await addWish(req({ title: "Different target" }), ctx({ listId })),
  );
  const conflict = await repeat(other);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toEqual({
    error: { code: "operation_conflict" },
  });
  expect(
    await prisma.reservation.count({
      where: { wishId: { in: [wishId, other] } },
    }),
  ).toBe(1);
  expect(
    await prisma.mobileOperation.count({
      where: { userId: reader.id, key },
    }),
  ).toBe(1);
  expect(
    await prisma.accountEmail.count({
      where: { key: `wish-reserved/${active[0].id}` },
    }),
  ).toBe(1);
});
it("offers the product image without saving it, respects rate limits and uploads only a chosen photo", async () => {
  const listId = await created(await addList(req(list)));
  const data = await sharp({
    create: { width: 125, height: 125, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const image = {
    contentType: "image/png",
    data,
    width: 125,
    height: 125,
    bytes: data.length,
  };
  const url = "https://shop.example.test/cup";
  const signal = new AbortController().signal;
  const api = createApi("https://local.test", async (path, options) => {
    const request = new Request(path, options);
    return request.url.endsWith("/media/suggestion")
      ? suggest(request)
      : addWish(request, ctx({ listId }));
  });
  vi.mocked(suggestRemoteImage)
    .mockRejectedValueOnce(
      new RemoteResourceError("blocked", "Busy", 429, "45"),
    )
    .mockResolvedValueOnce(image);
  const before = Date.now();
  const limited = await api
    .suggest(listId, url, owner.token, signal)
    .catch((error: unknown) => error);
  expect(limited).toMatchObject({ code: "rate_limited" });
  expect((limited as { retryAt: number }).retryAt).toBeGreaterThanOrEqual(
    before + 45000,
  );
  const preview = await api.suggest(listId, url, owner.token, signal);
  expect(preview?.size).toBe(data.length);
  expect(await prisma.wish.count({ where: { wishlistId: listId } })).toBe(0);
  if (!preview) throw Error("Missing test image");
  const input = {
    externalUrl: url,
    title: "Coffee cup",
    price: "16,50",
    currency: "GBP" as const,
    priority: "4" as const,
  };
  const plain = await api.change(
    { kind: "wish", listId, input },
    randomUUID(),
    owner.token,
    signal,
  );
  const chosen = await api.change(
    { kind: "wish", listId, input, photo: { file: preview, alt: "Cup" } },
    randomUUID(),
    owner.token,
    signal,
  );
  expect(
    await prisma.media.findUnique({ where: { wishId: plain.id } }),
  ).toBeNull();
  expect(
    await prisma.wish.findUnique({
      where: { id: chosen.id },
      include: { image: true },
    }),
  ).toMatchObject({
    externalUrl: url,
    priceMinor: 1650,
    currency: "GBP",
    priority: 4,
    image: { alt: "Cup" },
  });
});
