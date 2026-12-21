import { randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET as collections } from "@/app/api/v1/collections/route";
import { GET as library } from "@/app/api/v1/library/route";
import { GET as list } from "@/app/api/v1/lists/[listId]/route";
import { GET, POST } from "@/app/api/v1/lists/[listId]/settings/route";
import { GET as wish } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/route";
import { POST as addList } from "@/app/api/v1/lists/route";
import { GET as lists } from "@/app/api/v1/lists/route";
import { GET as person } from "@/app/api/v1/people/route";
import { readableImage } from "@/features/media/service/media";
import { mediaStorage } from "@/features/media/service/storage";
import { imageStoragePaths } from "@/features/media/variants";
import { listThemeIds } from "@/features/premium/themes";
import {
  enableReservationGroup,
  inviteToReservation,
  respondToReservation,
} from "@/features/reservation/service/groups";
import { reserveWish } from "@/features/reservation/service/reservations";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { listReview, listSettings } from "@/mobile-api/v1/records";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

vi.mock("@/i18n/server-navigation", () => ({ revalidatePath: vi.fn() }));
// Keep repeated test runs out of the running simulator's shared source bucket.
vi.mock("@/features/auth/service/request-limit", async (importOriginal) => {
  const service =
    await importOriginal<
      typeof import("@/features/auth/service/request-limit")
    >();
  const run = crypto.randomUUID();
  return {
    ...service,
    limitAuthRequest: (scope: string, id: string, limit: number) =>
      service.limitAuthRequest(`${scope}-${run}`, id, limit),
  };
});
assertTestDatabase(process.env);
const actor = () => ({ id: randomUUID(), token: generateRandomToken() });
const owner = actor(),
  admin = actor(),
  member = actor(),
  visitor = actor(),
  unverified = actor();
const actors = [owner, admin, member, visitor, unverified];
const web = generateRandomToken();
const listId = randomUUID();
const where = { id: listId };
const context = { params: Promise.resolve({ listId }) };
const original = {
  title: "Weekend",
  description: "Ideas",
  access: "PRIVATE",
} as const;
const update = {
  action: "save",
  version: "",
  access: "PRIVATE",
  theme: "wedding",
  photoAction: "keep",
  reservationsEnabled: false,
  title: " Spring ",
  description: " ",
};
async function current(id: string = listId) {
  const result = await GET(request(admin.token), {
    params: Promise.resolve({ listId: id }),
  });
  expect(result.status).toBe(200);
  return listSettings.parse(await result.json());
}
function request(token?: string, input?: unknown, path = "", counts = false) {
  return new Request(`https://localhost/api/v1/test${path}`, {
    method: input ? "POST" : "GET",
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(counts && { "X-Wishlist-Counts": "1" }),
      "content-type": "application/json",
    },
    body: input ? JSON.stringify(input) : undefined,
  });
}
const save = (token: string, input: unknown = update) =>
  POST(request(token, input), context);
beforeAll(async () => {
  await prisma.user.createMany({
    data: actors.map(({ id }) => ({
      id,
      username: id,
      email: `${id}@example.test`,
      emailVerified: id !== unverified.id,
      postingRulesVersion: 1,
      postingRulesAcceptedAt: new Date(),
    })),
  });
  for (const actor of actors)
    await createSession(actor.token, actor.id, prisma, "MOBILE");
  await createSession(web, owner.id);
  await prisma.wishlist.create({
    data: {
      id: listId,
      title: original.title,
      description: original.description,
      ownerId: owner.id,
      visibility: original.access,
      theme: "wedding",
      reservationsEnabled: false,
      memberships: {
        create: [
          { userId: owner.id, role: "ADMIN" },
          { userId: admin.id, role: "ADMIN" },
          { userId: member.id },
        ],
      },
    },
  });
  update.version = (await current()).version;
});
afterAll(async () => {
  await prisma.wishlist.deleteMany({ where: { ownerId: owner.id } });
  await prisma.user.deleteMany({
    where: { id: { in: actors.map((actor) => actor.id) } },
  });
  await prisma.$disconnect();
});
it("restricts the original fields and the write to verified device admins", async () => {
  for (const [token, status] of [
    [undefined, 401],
    [web, 401],
    [unverified.token, 403],
    [member.token, 404],
    [visitor.token, 404],
  ] as const) {
    expect((await GET(request(token), context)).status).toBe(status);
    expect((await POST(request(token, update), context)).status).toBe(status);
  }
  for (const token of [owner.token, admin.token]) {
    const response = await GET(request(token), context);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({
      id: listId,
      ...original,
      premiumActive: false,
      theme: "wedding",
    });
  }
  for (const invalid of [
    { title: " " },
    { description: "x".repeat(2001) },
    { theme: "made-up" },
    { reservationsEnabled: undefined },
    { visibility: "PUBLIC" },
    { version: undefined },
  ])
    expect((await save(owner.token, { ...update, ...invalid })).status).toBe(
      400,
    );
  const rejected = await save(admin.token, {
    ...update,
    title: "I will kill you",
  });
  expect(rejected.status).toBe(422);
  expect(await rejected.json()).toEqual({ error: { code: "text_rejected" } });
});

it("serializes concurrent edits, clears optional text and preserves every other setting", async () => {
  const competing = { ...update, title: "Autumn" };
  const replies = await Promise.all([
    save(owner.token),
    save(admin.token, competing),
  ]);
  expect(replies.map((r) => r.status).sort()).toEqual([204, 409]);
  const won = replies[0].status === 204 ? update : competing;
  try {
    const current = await prisma.wishlist.findUniqueOrThrow({ where });
    expect(current).toMatchObject({
      title: won.title.trim(),
      description: null,
      visibility: "PRIVATE",
      publication: "PUBLISHED",
      reservationsEnabled: false,
      theme: "wedding",
    });
    expect((await save(owner.token, won)).status).toBe(409);
    expect(
      (await prisma.wishlist.findUniqueOrThrow({ where })).updatedAt,
    ).toEqual(current.updatedAt);
    const change = {
      ...update,
      version: listSettings.parse(
        await (await GET(request(admin.token), context)).json(),
      ).version,
      title: "Revised",
    };
    expect((await save(admin.token, change)).status).toBe(204);
  } finally {
    await prisma.wishlist.update({
      where,
      data: { title: original.title, description: original.description },
    });
  }
});

it("rejects a changed audience, demotion or archived list before writing", async () => {
  const membership = { wishlistId: listId, userId: admin.id };
  try {
    await prisma.wishlist.update({ where, data: { publication: "DRAFT" } });
    expect((await save(admin.token)).status).toBe(409);
    expect((await GET(request(member.token), context)).status).toBe(404);
    await prisma.wishlist.update({ where, data: { publication: "PUBLISHED" } });
    await prisma.membership.updateMany({
      where: membership,
      data: { role: "MEMBER" },
    });
    expect((await save(admin.token)).status).toBe(404);
    expect((await GET(request(admin.token), context)).status).toBe(404);
    await prisma.wishlist.update({ where, data: { archivedAt: new Date() } });
    expect((await save(owner.token)).status).toBe(404);
    expect((await prisma.wishlist.findUniqueOrThrow({ where })).title).toBe(
      original.title,
    );
  } finally {
    await prisma.wishlist.update({
      where,
      data: { publication: "PUBLISHED", archivedAt: null },
    });
    await prisma.membership.updateMany({
      where: membership,
      data: { role: "ADMIN" },
    });
  }
});

it("counts active reservations without names, hidden or fulfilled wishes across all list reads", async () => {
  const id = randomUUID(),
    booking = randomUUID();
  await prisma.wishlist.create({
    data: {
      id,
      title: "Counting",
      ownerId: owner.id,
      memberships: {
        create: [{ userId: owner.id, role: "ADMIN" }, { userId: member.id }],
      },
      favorites: { create: { userId: member.id } },
      wishes: {
        create: [
          { title: "One", authorId: owner.id },
          { title: "Hidden", hidden: true, authorId: owner.id },
          { title: "Done", fulfilledAt: new Date(), authorId: owner.id },
          {
            title: "Taken",
            authorId: owner.id,
            reservations: { create: { id: booking, userId: visitor.id } },
          },
        ],
      },
    },
  });
  const parent = { params: Promise.resolve({ listId: id }) };
  const read = (token?: string, query = "") =>
    request(token, undefined, query, true);
  const totals = { availableWishCount: 1, reservedWishCount: 1 };
  const legacy = await list(request(member.token), parent);
  expect(await legacy.json()).not.toHaveProperty("reservedWishCount");
  const detail = await (await list(read(), parent)).json();
  expect(detail).toMatchObject(totals);
  expect(JSON.stringify(detail)).not.toContain(visitor.id);
  expect(JSON.stringify(detail)).not.toContain(booking);
  for (const response of await Promise.all([
    lists(read(owner.token)),
    library(read(member.token)),
    collections(read(undefined, `?source=browse&owner=${owner.id}`)),
    collections(read(member.token, "?source=favorites&view=lists")),
    person(read(undefined, `?username=${owner.id}&lang=en&page=1`)),
  ])) {
    expect(response.status).toBe(200);
    expect((await response.json()).items).toContainEqual(
      expect.objectContaining({ id, ...totals }),
    );
  }
  await prisma.reservation.update({
    where: { id: booking },
    data: { endedAt: new Date() },
  });
  expect(await (await list(read(member.token), parent)).json()).toMatchObject({
    availableWishCount: 2,
    reservedWishCount: 0,
  });
});

const expiresAt = new Date(Date.now() + 3600000);
const grant = (userId: string) =>
  prisma.premiumGrant.create({
    data: { userId, startsAt: new Date(Date.now() - 10000), expiresAt },
  });
async function actions(id: string) {
  const base = await current(id);
  const post = (input: unknown) =>
    POST(request(admin.token, input), {
      params: Promise.resolve({ listId: id }),
    });
  const data = {
    action: "save",
    title: base.title,
    description: base.description ?? "",
    theme: base.theme,
    photoAction: "keep",
    access: base.access,
    reservationsEnabled: base.reservationsEnabled,
    version: base.version,
  };
  async function review(
    access = base.access,
    reservationsEnabled = base.reservationsEnabled,
  ) {
    const response = await post({
      version: base.version,
      action: "review",
      access,
      reservationsEnabled,
    });
    expect(response.status).toBe(200);
    return listReview.parse(await response.json());
  }
  return { post, data, review };
}
it("keeps reservations while paused, reviews fresh titles before hiding and restores saved private access after expiry", async () => {
  const id = randomUUID(),
    one = randomUUID(),
    two = randomUUID(),
    three = randomUUID();
  const memberships = {
    create: [
      { userId: owner.id, role: "ADMIN" as const },
      { userId: admin.id, role: "ADMIN" as const },
      { userId: member.id },
    ],
  };
  await prisma.wishlist.create({
    data: {
      id,
      ownerId: owner.id,
      title: "June",
      memberships,
      guestLinks: {
        create: {
          label: "Family",
          tokenHash: randomBytes(32).toString("hex"),
          expiresAt,
        },
      },
      wishes: {
        create: [
          {
            id: one,
            title: "Tea",
            authorId: owner.id,
            reservations: {
              create: {
                id: one,
                userId: member.id,
                groupEnabled: true,
                participants: {
                  create: [
                    {
                      userId: admin.id,
                      status: "ACCEPTED",
                      acceptedAt: new Date(),
                      expiresAt,
                    },
                    {
                      userId: visitor.id,
                      inviterId: member.id,
                      status: "PENDING",
                      expiresAt,
                    },
                  ],
                },
              },
            },
          },
          {
            id: two,
            title: "Book",
            authorId: owner.id,
            reservations: { create: { id: two, userId: visitor.id } },
          },
          { id: three, title: "Bird", authorId: owner.id },
        ],
      },
    },
  });
  const active = () =>
    prisma.reservation.count({
      where: { wish: { wishlistId: id }, endedAt: null },
    });
  const pause = await actions(id);
  const off = { ...pause.data, reservationsEnabled: false };
  expect((await pause.post(off)).status).toBe(409);
  const { confirmation } = await pause.review("PUBLIC", false);
  expect((await pause.post({ ...off, confirmation })).status).toBe(204);
  expect(await active()).toBe(2);
  await expect(enableReservationGroup(visitor.id, two)).rejects.toThrow(
    /disabled/,
  );
  await expect(respondToReservation(visitor.id, one, true)).rejects.toThrow(
    /disabled/,
  );
  await expect(inviteToReservation(member.id, one, owner.id)).rejects.toThrow(
    /disabled/,
  );
  await expect(reserveWish(member.id, id, three)).rejects.toThrow();
  expect(
    await prisma.reservationParticipant.count({
      where: { reservationId: one, status: "ACCEPTED" },
    }),
  ).toBe(1);
  const resume = await actions(id);
  expect(
    (await resume.post({ ...resume.data, reservationsEnabled: true })).status,
  ).toBe(204);
  await enableReservationGroup(visitor.id, two);
  await respondToReservation(visitor.id, one, true);
  expect(
    await prisma.reservationParticipant.count({
      where: { reservationId: one, status: "ACCEPTED" },
    }),
  ).toBe(2);
  const premium = await grant(admin.id);
  const restrict = await actions(id);
  const privateSave = {
    ...restrict.data,
    access: "PRIVATE",
    theme: "cosmic",
    confirmation: (await restrict.review("PRIVATE")).confirmation,
  };
  expect(
    (await restrict.post({ ...privateSave, theme: "classic" })).status,
  ).toBe(403);
  expect((await restrict.post(privateSave)).status).toBe(403);
  expect((await current(id)).theme).toBe("classic");
  const plan = await grant(owner.id);
  expect((await restrict.post(privateSave)).status).toBe(204);
  expect(await active()).toBe(1);
  expect(
    (await prisma.reservation.findUniqueOrThrow({ where: { id: two } }))
      .endedAt,
  ).toBeTruthy();
  for (const theme of listThemeIds) {
    const editor = await actions(id);
    expect((await editor.post({ ...editor.data, theme })).status).toBe(204);
    expect((await current(id)).theme).toBe(theme);
  }
  await prisma.premiumGrant.updateMany({
    where: { id: { in: [plan.id, premium.id] } },
    data: { revokedAt: new Date() },
  });
  const hide = await actions(id);
  expect((await hide.post({ ...hide.data, theme: "wedding" })).status).toBe(
    403,
  );
  const first = await hide.review("HIDDEN");
  expect(first.titles).toEqual(["Tea"]);
  expect(JSON.stringify(first)).not.toContain(member.id);
  expect(JSON.stringify(first)).not.toContain(one);
  await prisma.reservation.create({
    data: { userId: member.id, wishId: three },
  });
  const hidden = { ...hide.data, access: "HIDDEN" };
  expect(
    (await hide.post({ ...hidden, confirmation: first.confirmation })).status,
  ).toBe(409);
  expect(await active()).toBe(2);
  const second = await hide.review("HIDDEN");
  expect(second.titles.sort()).toEqual(["Bird", "Tea"]);
  expect(
    (await hide.post({ ...hidden, confirmation: second.confirmation })).status,
  ).toBe(204);
  expect(await active()).toBe(0);
  const readAdminWish = () =>
    wish(request(admin.token, undefined, "?lang=fi"), {
      params: Promise.resolve({ listId: id, wishId: one }),
    });
  const hiddenWish = await readAdminWish();
  expect(hiddenWish.status).toBe(200);
  expect(hiddenWish.headers.get("X-Wishlist-Access")).toBe("hidden-list");
  expect(await current(id)).toMatchObject({
    access: "HIDDEN",
    visibility: "PRIVATE",
    theme: "cosmic",
    premiumActive: false,
  });
  const publish = await actions(id);
  const again = await publish.review("PRIVATE");
  expect(again.guestLinks).toBe(1);
  expect(
    (
      await publish.post({
        ...publish.data,
        access: "PRIVATE",
        confirmation: again.confirmation,
      })
    ).status,
  ).toBe(204);
  const publishedWish = await readAdminWish();
  expect(publishedWish.status).toBe(200);
  expect(publishedWish.headers.has("X-Wishlist-Access")).toBe(false);
  const open = await actions(id);
  expect(
    (
      await open.post({
        ...open.data,
        theme: "classic",
        access: "PUBLIC",
        confirmation: (await open.review("PUBLIC")).confirmation,
      })
    ).status,
  ).toBe(204);
  expect(await active()).toBe(0);
  expect(
    (await prisma.guestLink.findFirstOrThrow({ where: { wishlistId: id } }))
      .expiresAt,
  ).toEqual(expiresAt);
});

it("creates with a cover once, protects existing art, removes it and requires a fresh, explicit delete", async () => {
  const images = new Set<string>();
  const bytes = await sharp({
    create: { width: 320, height: 240, channels: 3, background: "coral" },
  })
    .png()
    .toBuffer();
  function upload(key: string, fields: unknown, alt: string, valid = true) {
    const form = new FormData();
    form.set(key, JSON.stringify(fields));
    form.set(
      "image",
      valid ? new Blob([new Uint8Array(bytes)]) : new Blob(["not a photo"]),
      "cover.png",
    );
    form.set("alt", alt);
    return form;
  }
  const key = randomUUID();
  const send = (form: FormData) =>
    new Request("https://localhost/api/v1/test", {
      method: "POST",
      body: form,
      headers: {
        authorization: `Bearer ${owner.token}`,
        "idempotency-key": key,
      },
    });
  const make = () =>
    addList(
      send(
        upload(
          "list",
          {
            title: "My cover",
            access: "PUBLIC",
            reservationsEnabled: true,
            description: "",
          },
          "Peach",
        ),
      ),
    );
  try {
    const first = await make();
    expect(first.status).toBe(201);
    const { id } = await first.json();
    expect(await (await make()).json()).toEqual({ id });
    const target = { params: Promise.resolve({ listId: id }) };
    const membership = { userId: admin.id, wishlistId: id };
    await prisma.membership.create({ data: { ...membership, role: "ADMIN" } });
    const art = (await current(id)).image!;
    images.add(art.id);
    expect(art.alt).toBe("Peach");
    const replace = await actions(id);
    const photo = { ...replace.data, photoAction: "replace" };
    expect(
      (await POST(send(upload("settings", photo, "Bad", false)), target))
        .status,
    ).toBe(400);
    expect((await current(id)).image?.id).toBe(art.id);
    expect(
      (await POST(send(upload("settings", photo, "Orange")), target)).status,
    ).toBe(204);
    const second = (await current(id)).image!;
    images.add(second.id);
    expect(second.alt).toBe("Orange");
    expect(await readableImage(art.id, null)).toBeNull();
    const remove = await actions(id);
    expect(
      (await remove.post({ ...remove.data, photoAction: "remove" })).status,
    ).toBe(204);
    expect((await current(id)).image).toBeNull();
    expect(await readableImage(second.id, owner.id)).toBeNull();
    const oldDelete = {
      action: "delete",
      confirmed: true,
      version: remove.data.version,
    };
    expect((await remove.post(oldDelete)).status).toBe(409);
    const clean = await actions(id);
    expect(
      (
        await POST(
          send(
            upload(
              "settings",
              { ...clean.data, photoAction: "replace" },
              "Last",
            ),
          ),
          target,
        )
      ).status,
    ).toBe(204);
    const last = (await current(id)).image!;
    images.add(last.id);
    const wishId = randomUUID();
    await prisma.wishlist.update({
      where: { id },
      data: {
        wishes: {
          create: {
            id: wishId,
            authorId: owner.id,
            title: "Cup",
            reservations: { create: { userId: member.id } },
          },
        },
        guestLinks: {
          create: {
            label: "Family",
            tokenHash: randomBytes(32).toString("hex"),
            expiresAt,
          },
        },
        invitations: {
          create: {
            email: "nobody@example.test",
            inviterId: owner.id,
            expiresAt,
            role: "MEMBER",
            locale: "en",
          },
        },
        favorites: { create: { userId: member.id } },
      },
    });
    const del = { action: "delete", version: (await current(id)).version };
    expect((await clean.post(del)).status).toBe(400);
    await prisma.membership.updateMany({
      where: membership,
      data: { role: "MEMBER" },
    });
    expect((await clean.post({ ...del, confirmed: true })).status).toBe(404);
    expect(await readableImage(last.id, null)).toBeTruthy();
    expect(
      (await POST(request(owner.token, { ...del, confirmed: true }), target))
        .status,
    ).toBe(204);
    expect((await list(request(owner.token), target)).status).toBe(404);
    expect(await readableImage(last.id, owner.id)).toBeNull();
    const filters = { where: { wishlistId: id } };
    expect(
      await Promise.all([
        prisma.wish.count(filters),
        prisma.invitation.count(filters),
        prisma.guestLink.count(filters),
        prisma.membership.count(filters),
        prisma.favoriteList.count(filters),
        prisma.reservation.count({ where: { wishId } }),
      ]),
    ).toEqual([0, 0, 0, 0, 0, 0]);
  } finally {
    for (const image of await prisma.media.findMany({
      where: { id: { in: [...images] }, provider: "LOCAL" },
    })) {
      await prisma.media.delete({ where: { id: image.id } });
      for (const path of imageStoragePaths(image))
        await mediaStorage.delete("LOCAL", path);
    }
  }
});
