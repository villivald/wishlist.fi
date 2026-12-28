import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET as collections } from "@/app/api/v1/collections/route";
import { POST as leave } from "@/app/api/v1/library/leave/route";
import { GET as library } from "@/app/api/v1/library/route";
import { GET as list } from "@/app/api/v1/lists/[listId]/route";
import { GET as wish } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/route";
import { GET as wishes } from "@/app/api/v1/lists/[listId]/wishes/route";
import { GET as lists } from "@/app/api/v1/lists/route";
import { GET as media } from "@/app/api/v1/media/[id]/route";
import { GET as person } from "@/app/api/v1/people/route";
import { GET as picks } from "@/app/api/v1/picks/route";
import { POST as preferences } from "@/app/api/v1/preferences/route";
import {
  GET as profile,
  POST as saveProfile,
} from "@/app/api/v1/profile/route";
import { GET as reservations } from "@/app/api/v1/reservations/route";
import { GET as currentSession } from "@/app/api/v1/session/route";
import { readProfile, updateProfile } from "@/features/account/service/account";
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

vi.mock("@/i18n/server-navigation", () => ({ revalidatePath: vi.fn() }));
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
      postingRulesVersion: 1,
      postingRulesAcceptedAt: new Date(),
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
  const legacy = await ok(await library(request(owner.token)));
  expect(legacy.items[0]).not.toHaveProperty("previewImages");
  const optedIn = request(owner.token);
  optedIn.headers.set("X-Wishlist-Previews", "1");
  const withPhotos = await ok(await library(optedIn));
  expect(withPhotos.items[0]).toMatchObject({
    id: listId,
    previewImages: mine.items[0].previewImages,
  });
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
it("changes only a verified device account's email language", async () => {
  function post(token?: string, body = '{"locale":"fi"}') {
    const headers = request(token).headers;
    headers.set("Content-Type", "application/json");
    return preferences(
      new Request("https://localhost/api/v1/preferences", {
        method: "POST",
        headers,
        body,
      }),
    );
  }
  const read = async (token: string) =>
    (await ok(await currentSession(request(token)))).user.locale;
  const original = await read(member.token);
  const untouched = await read(other.token);
  const locale = original === "en" ? "fi" : "en";
  expect((await post()).status).toBe(401);
  expect((await post(web)).status).toBe(401);
  expect((await post(unverified.token)).status).toBe(403);
  for (const body of [
    '{"locale":"sv"}',
    '{"locale":"fi","locale":"en"}',
    JSON.stringify({ locale, userId: other.id }),
    JSON.stringify({ locale, appearance: "light" }),
  ]) {
    expect((await post(member.token, body)).status).toBe(400);
  }
  expect((await post(member.token, " ".repeat(257))).status).toBe(413);
  expect(await read(member.token)).toBe(original);
  try {
    for (let i = 0; i < 2; i++) {
      const result = await post(member.token, JSON.stringify({ locale }));
      expect(result.status).toBe(204);
      expect(result.headers.get("cache-control")).toContain("no-store");
      expect(await read(member.token)).toBe(locale);
    }
    expect(await read(other.token)).toBe(untouched);
  } finally {
    await prisma.user.update({
      where: { id: member.id },
      data: { locale: original },
    });
  }
});

it("limits profile and joined lists to the verified caller and masks hidden memberships", async () => {
  for (const get of [library, profile]) {
    expect((await get(request())).status).toBe(401);
    expect((await get(request(unverified.token))).status).toBe(403);
  }
  expect(await ok(await profile(request(member.token)))).toEqual({
    username: member.id,
    email: `${member.id}@example.test`,
    name: null,
    description: null,
    image: null,
  });
  expect((await profile(request(other.token, `?id=${member.id}`))).status).toBe(
    400,
  );
  expect((await ok(await lists(request(member.token)))).items).toEqual([]);
  expect((await ok(await library(request(other.token)))).items).toEqual([]);
  expect((await ok(await library(request(member.token)))).items).toMatchObject([
    { id: listId, isOwner: false, canManage: false },
  ]);
  expect((await ok(await library(request(admin.token)))).items).toMatchObject([
    { id: listId, isOwner: false, canManage: true },
  ]);
  const secret = await prisma.wishlist.create({
    data: {
      ownerId: owner.id,
      title: "Secret",
      publication: "DRAFT",
      memberships: {
        create: [
          { userId: owner.id, role: "ADMIN" },
          { userId: member.id, role: "MEMBER" },
        ],
      },
    },
  });
  try {
    const rows = (await ok(await library(request(member.token)))).items;
    expect(rows).toContainEqual({ hidden: true });
    expect(JSON.stringify(rows)).not.toContain(secret.id);
    expect(JSON.stringify(rows)).not.toContain(secret.title);
  } finally {
    await prisma.wishlist.delete({ where: { id: secret.id } });
  }
});
const expanded = (token?: string) => {
  const view = request(token);
  view.headers.set("X-Wishlist-Membership", "1");
  view.headers.set("X-Wishlist-Previews", "1");
  return view;
};
const depart = (token: string | undefined, input: unknown) =>
  leave(
    new Request("https://localhost/api/v1/library/leave", {
      method: "POST",
      headers: {
        ...(token && { authorization: `Bearer ${token}` }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    }),
  );

it("limits leaving to the exact reviewed membership, including across hiding and rejoining", async () => {
  const membershipId = randomUUID();
  const adminId = randomUUID();
  const ownerId = randomUUID();
  const { id } = await prisma.wishlist.create({
    data: {
      title: "Not for hidden cards",
      ownerId: owner.id,
      publication: "DRAFT",
      memberships: {
        create: [
          { id: ownerId, userId: owner.id, role: "ADMIN" },
          { id: membershipId, userId: member.id },
          { id: adminId, userId: admin.id, role: "ADMIN" },
        ],
      },
    },
  });
  const where = { id };
  const page = context({ listId: id });
  const input = {
    membershipId,
    confirmed: true,
    access: "HIDDEN",
    canManage: false,
  };
  try {
    const rows = (await ok(await library(expanded(member.token)))).items;
    expect(rows).toContainEqual({ hidden: true, membershipId });
    expect(JSON.stringify(rows)).not.toContain(id);
    expect((await list(expanded(member.token), page)).status).toBe(404);
    expect(await ok(await list(expanded(admin.token), page))).toMatchObject({
      membershipId: adminId,
      canManage: true,
    });
    expect(
      await ok(await list(expanded(owner.token), page)),
    ).not.toHaveProperty("membershipId");
    expect(await ok(await list(request(admin.token), page))).not.toHaveProperty(
      "membershipId",
    );
    for (const token of [undefined, web])
      expect((await depart(token, input)).status).toBe(401);
    expect((await depart(unverified.token, input)).status).toBe(403);
    for (const invalid of [
      { confirmed: false },
      { confirmed: undefined },
      { listId: id },
    ])
      expect(
        (await depart(member.token, { ...input, ...invalid })).status,
      ).toBe(400);
    expect((await depart(admin.token, input)).status).toBe(404);
    expect(
      (
        await depart(owner.token, {
          ...input,
          membershipId: ownerId,
          canManage: true,
        })
      ).status,
    ).toBe(409);
    expect(
      (await depart(admin.token, { ...input, membershipId: adminId })).status,
    ).toBe(409);
    await prisma.wishlist.update({ where, data: { publication: "PUBLISHED" } });
    expect(await ok(await list(expanded(member.token), page))).toMatchObject({
      membershipId,
      canManage: false,
    });
    expect(
      await ok(await list(expanded(other.token), page)),
    ).not.toHaveProperty("membershipId");
    expect((await depart(member.token, input)).status).toBe(409);
    await prisma.wishlist.update({ where, data: { publication: "DRAFT" } });
    expect((await depart(member.token, input)).status).toBe(204);
    const replacement = await prisma.membership.create({
      data: { wishlistId: id, userId: member.id },
    });
    expect((await depart(member.token, input)).status).toBe(404);
    const pending = await prisma.invitation.create({
      data: {
        wishlistId: id,
        inviterId: admin.id,
        email: "guest@example.test",
        role: "MEMBER",
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    expect(
      (
        await depart(admin.token, {
          ...input,
          membershipId: adminId,
          canManage: true,
        })
      ).status,
    ).toBe(204);
    expect(
      (await prisma.invitation.findUniqueOrThrow({ where: { id: pending.id } }))
        .revokedAt,
    ).not.toBeNull();
    expect(
      (await prisma.membership.findMany({ where: { wishlistId: id } }))
        .map((row) => row.id)
        .sort(),
    ).toEqual([ownerId, replacement.id].sort());
  } finally {
    await prisma.wishlist.delete({ where });
  }
});

it.each(["PUBLIC", "PRIVATE"] as const)(
  "preserves only independent access and reservations after leaving a %s list",
  async (visibility) => {
    const membershipId = randomUUID();
    const reservationId = randomUUID();
    const { id } = await prisma.wishlist.create({
      data: {
        title: "Leaving",
        ownerId: owner.id,
        visibility,
        memberships: {
          create: [
            { userId: owner.id, role: "ADMIN" },
            { userId: member.id, id: membershipId },
          ],
        },
        wishes: {
          create: {
            title: "Coffee",
            authorId: owner.id,
            reservations: { create: { id: reservationId, userId: member.id } },
          },
        },
      },
    });
    try {
      const input = {
        membershipId,
        confirmed: true,
        access: visibility,
        canManage: false,
      };
      const responses = await Promise.all([
        depart(member.token, input),
        depart(member.token, input),
      ]);
      const [success, duplicate] = responses
        .map((response) => response.status)
        .sort();
      expect(success).toBe(204);
      expect([404, 409]).toContain(duplicate);
      const booking = await prisma.reservation.findUniqueOrThrow({
        where: { id: reservationId },
      });
      expect(!!booking.endedAt).toBe(visibility === "PRIVATE");
      const detail = await list(
        expanded(member.token),
        context({ listId: id }),
      );
      expect(detail.status).toBe(visibility === "PRIVATE" ? 404 : 200);
      expect(await detail.json()).not.toHaveProperty("membershipId");
    } finally {
      await prisma.wishlist.delete({ where: { id } });
    }
  },
);

const collection = async (query: string) =>
  ok(await collections(request(other.token, `?source=${query}`)));
it("allows only public discovery before verification and rejects invalid credentials", async () => {
  for (const token of [undefined, unverified.token]) {
    const read = async (view: string) =>
      ok(
        await collections(
          request(token, `?source=browse&view=${view}&owner=${owner.id}`),
        ),
      );
    expect(await read("lists")).toMatchObject({
      items: [{ id: listId }],
      counts: null,
    });
    expect(await read("wishes")).toMatchObject({
      items: [{ id: wishId, status: "available" }],
      counts: null,
    });
    const people = await ok(
      await collections(request(token, "?source=browse&view=people")),
    );
    expect(people.counts).toBeNull();
    expect(JSON.stringify(people)).not.toContain("@example.test");
  }
  for (const token of [web, generateRandomToken()]) {
    expect((await collections(request(token, "?source=browse"))).status).toBe(
      401,
    );
  }
  expect(
    (await collections(request(undefined, "?source=favorites"))).status,
  ).toBe(401);
});
it("shows only eligible ordered picks, translated through to wish detail, without changing old responses", async () => {
  const extra = randomUUID();
  vi.stubEnv("CURATED_WISHLIST_IDS", `${extra},${listId}:children`);
  const update = (reservationsEnabled: boolean) =>
    prisma.wishlist.update({
      where: { id: listId },
      data: { reservationsEnabled },
    });
  const read = async () => ok(await picks(request(undefined, "?lang=fi")));
  const pick = () => request(undefined, "?lang=fi&from=pick");
  try {
    await prisma.wishlist.create({
      data: {
        id: extra,
        title: "Second list",
        memberships: { create: { userId: owner.id, role: "ADMIN" } },
        ownerId: owner.id,
        reservationsEnabled: false,
      },
    });
    expect(await read()).toMatchObject([{ id: extra }]);
    expect((await list(pick(), parent)).status).toBe(404);
    await update(false);
    expect(await read()).toMatchObject([
      { id: extra, title: "Second list" },
      {
        id: listId,
        title: "Lapsille",
        image: { id: imageId },
        description: "Leikkiin ja perheen yhteiseen arkeen.",
      },
    ]);
    const browse = await ok(
      await collections(request(undefined, "?source=browse&lang=en")),
    );
    expect(browse.items.slice(0, 2)).toMatchObject([
      { id: extra, featured: true },
      { id: listId, title: "For Kids", featured: true },
    ]);
    for (const filter of [`owner=${owner.id}`, "page=2"]) {
      const page = await ok(
        await collections(
          request(undefined, `?source=browse&lang=fi&${filter}`),
        ),
      );
      expect(page.items).not.toContainEqual(
        expect.objectContaining({ featured: true }),
      );
    }
    expect(await ok(await list(pick(), parent))).toMatchObject({
      title: "Lapsille",
      curated: true,
      owner: null,
    });
    expect(await ok(await wish(pick(), detail))).toMatchObject({
      wishlist: { title: "Lapsille" },
      curated: true,
    });
    const old = await ok(await list(request(), parent));
    expect(old.title).toBe("Weekend");
    expect(old).not.toHaveProperty("curated");
    for (const data of [
      { visibility: "PRIVATE" as const },
      { visibility: "PUBLIC" as const, publication: "DRAFT" as const },
      { publication: "PUBLISHED" as const, archivedAt: new Date() },
    ]) {
      await prisma.wishlist.update({ where: { id: listId }, data });
      expect(await read()).toMatchObject([{ id: extra }]);
      expect(
        (await list(request(owner.token, "?lang=en&from=pick"), parent)).status,
      ).toBe(404);
    }
  } finally {
    vi.unstubAllEnvs();
    await prisma.wishlist.update({
      where: { id: listId },
      data: {
        visibility: "PUBLIC",
        publication: "PUBLISHED",
        archivedAt: null,
        reservationsEnabled: true,
      },
    });
    await prisma.wishlist.deleteMany({ where: { id: extra } });
  }
});

it("limits profiles and bylines to public owners and hides them after the last public list closes", async () => {
  const read = () =>
    person(request(undefined, `?username=${owner.id}&lang=en&page=1`));
  const open = () => request(undefined, "?lang=en&from=browse");
  const ownerPage = await ok(await read());
  expect(ownerPage).toMatchObject({
    username: owner.id,
    items: [{ id: listId, previewImages: [{ id: imageId }] }],
  });
  expect(JSON.stringify(ownerPage)).not.toContain("@example.test");
  for (const response of [
    await list(open(), parent),
    await wish(open(), detail),
  ]) {
    expect((await ok(response)).owner).toEqual({
      username: owner.id,
      name: null,
      image: null,
    });
  }
  for (const query of ["?lang=en&lang=fi", "?lang=de", "?lang=fi&email=a"]) {
    expect((await picks(request(undefined, query))).status).toBe(400);
    expect((await list(request(undefined, query), parent)).status).toBe(400);
  }
  expect(
    (await person(request(undefined, "?username=..&lang=en"))).status,
  ).toBe(400);
  expect((await picks(request(web, "?lang=en"))).status).toBe(401);
  const avatar = await replaceImage(
    owner.id,
    { kind: "avatar" },
    "Test portrait",
    await sharp({
      create: { width: 240, height: 240, channels: 3, background: "blue" },
    })
      .png()
      .toBuffer(),
  );
  const photo = () => media(request(), context({ id: avatar.id }));
  try {
    expect((await ok(await read())).image).toMatchObject({
      id: avatar.id,
      variantWidths: [64, 128],
    });
    expect(
      (await ok(await profile(request(owner.token)))).image.variantWidths,
    ).toEqual([]);
    expect(
      (await media(request(undefined, "?w=128"), context({ id: avatar.id })))
        .status,
    ).toBe(200);
    expect((await photo()).status).toBe(200);
    await prisma.wishlist.update({
      where: { id: listId },
      data: { visibility: "PRIVATE" },
    });
    expect((await read()).status).toBe(404);
    expect((await photo()).status).toBe(404);
    expect(
      (await list(request(owner.token, "?lang=en&from=browse"), parent)).status,
    ).toBe(404);
    expect(
      await ok(await list(request(owner.token, "?lang=en"), parent)),
    ).toMatchObject({ owner: null });
  } finally {
    const file = await prisma.media.delete({ where: { id: avatar.id } });
    if (file.provider === "LOCAL")
      for (const path of imageStoragePaths(file))
        await mediaStorage.delete("LOCAL", path);
    await prisma.wishlist.update({
      where: { id: listId },
      data: { visibility: "PUBLIC" },
    });
  }
});

it("restricts favorites to verified devices and validates collection parameters", async () => {
  expect(
    (await collections(request(unverified.token, "?source=favorites"))).status,
  ).toBe(403);
  for (const query of [
    "",
    "?source=other",
    "?source=browse&view=users",
    "?source=browse&page=1001",
    "?source=browse&page=0",
    "?source=browse&view=people&owner=xx",
    "?source=favorites&owner=xx",
    "?source=browse&source=favorites",
    "?source=browse&foo=1",
    "?source=browse&view=people&reservable=on",
    "?source=browse&q=one&q=two",
    "?source=browse&sort=priority",
    "?source=favorites&view=wishes&priority=6",
    "?source=browse&view=wishes&min=0",
    "?source=browse&view=wishes&sort=price-high",
    "?source=browse&view=wishes&currency=USD&min=3&max=2",
    "?source=browse&view=wishes&currency=EUR&min=0.005",
    "?source=favorites&view=wishes&currency=CAD",
    "?source=browse&mode=owners&view=people&q=Aino",
    "?source=favorites&mode=count",
    `?source=browse&q=${"a".repeat(121)}`,
  ])
    expect((await collections(request(other.token, query))).status).toBe(400);
  expect(await collection("favorites")).toMatchObject({
    view: "lists",
    items: [],
    counts: { lists: 0, wishes: 0, people: 0 },
  });
  expect(await collection(`browse&owner=${owner.id}`)).toMatchObject({
    view: "lists",
    items: [{ id: listId, ownerUsername: owner.id }],
  });
  expect(await collection("browse&view=people")).toMatchObject({
    view: "people",
  });
});
it("orders accessible favorites and keeps other people's saved items private", async () => {
  const byMember = async (view = "") =>
    ok(await collections(request(member.token, `?source=favorites${view}`)));
  await prisma.favoritePerson.create({
    data: { userId: member.id, personId: owner.id },
  });
  const people = await byMember();
  expect(people).toMatchObject({
    view: "people",
    counts: { people: 1 },
    items: [{ username: owner.id, publicListCount: 1 }],
  });
  expect(people.items[0]).not.toHaveProperty("email");
  expect(people.items[0]).not.toHaveProperty("id");
  await prisma.favoriteWish.create({ data: { userId: member.id, wishId } });
  expect(await byMember()).toMatchObject({
    view: "wishes",
    counts: { people: 1, wishes: 1 },
  });
  await prisma.favoriteList.create({
    data: { userId: member.id, wishlistId: listId },
  });
  expect(await byMember()).toMatchObject({
    view: "lists",
    counts: { lists: 1, wishes: 1, people: 1 },
    items: [{ id: listId }],
  });
  expect(await byMember("&view=people")).toEqual({
    ...people,
    counts: { lists: 1, wishes: 1, people: 1 },
  });
  expect(await collection("favorites")).toMatchObject({
    counts: { lists: 0, wishes: 0, people: 0 },
  });
});
it("filters and sorts before paging in both collections without changing accessible counts", async () => {
  const saved = async (params: string) =>
    ok(await collections(request(member.token, `?source=favorites&${params}`)));
  const ids = Array.from({ length: 25 }, () => randomUUID());
  const prefix = randomUUID();
  try {
    await prisma.wish.createMany({
      data: ids.map((id, i) => ({
        id,
        title: `${prefix} ${String(i).padStart(2, "0")}`,
        authorId: owner.id,
        wishlistId: listId,
        priceMinor: i * 100,
        currency: "EUR" as const,
        priority: i === 0 ? 5 : 1,
        createdAt: new Date(1600000000000 + i * 1000),
      })),
    });
    await prisma.favoriteWish.createMany({
      data: ids.map((wishId, i) => ({
        wishId,
        userId: member.id,
        createdAt: new Date(1600000000000 + i * 1000),
      })),
    });
    for (const read of [saved, (p: string) => collection("browse&" + p)]) {
      const base = `view=wishes&owner=${owner.id}&mode=pages&q=${prefix}`;
      expect(await read(base)).toMatchObject({
        totalPages: 2,
        hasNextPage: true,
      });
      expect(await read(base + "&page=2")).toMatchObject({
        items: [{ id: ids[0] }],
        hasNextPage: false,
      });
      expect(await read(base + "+00")).toMatchObject({
        items: [{ id: ids[0] }],
        totalPages: 1,
      });
      expect(
        await read(
          base + "&priority=5&currency=EUR&min=0&max=0,00&reservable=on",
        ),
      ).toMatchObject({ items: [{ id: ids[0] }] });
      for (const [sort, index] of [
        ["price-low", 0],
        ["price-high", 24],
        ["priority", 0],
        ["title", 0],
      ] as const)
        expect(
          (await read(base + `&currency=EUR&sort=${sort}`)).items[0].id,
        ).toBe(ids[index]);
      expect(
        await read(`view=wishes&mode=count&currency=EUR&min=20&q=${prefix}`),
      ).toEqual({ total: 5 });
      expect(
        await read(`view=lists&mode=owners&q=%40${owner.id}`),
      ).toContainEqual({ username: owner.id, name: null });
      expect(
        await read(`view=lists&q=%40${owner.id}&sort=title`),
      ).toMatchObject({ items: [{ id: listId }] });
      expect(
        await read(`view=people&q=%40${owner.id}&sort=title`),
      ).toMatchObject({ items: [{ username: owner.id }] });
    }
    expect(
      await saved("view=wishes&q=" + prefix + "&currency=USD"),
    ).toMatchObject({ view: "wishes", counts: { wishes: 26 }, items: [] });
    await prisma.wishlist.update({
      where: { id: listId },
      data: { publication: "DRAFT" },
    });
    expect(await saved("view=wishes&q=" + prefix)).toMatchObject({
      counts: { wishes: 0 },
      items: [],
    });
    expect(await saved("view=wishes&mode=count&q=" + prefix)).toEqual({
      total: 0,
    });
    expect(await saved("view=lists&mode=owners&q=" + owner.id)).toEqual([]);
  } finally {
    await prisma.wishlist.update({
      where: { id: listId },
      data: { publication: "PUBLISHED" },
    });
    await prisma.wish.deleteMany({ where: { id: { in: ids } } });
  }
});

it("rechecks picks, photos and reservation access independently from guest links after a block", async () => {
  const token = generateRandomToken();
  const link = await prisma.guestLink.create({
    data: {
      wishlistId: listId,
      label: "Guest",
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  const pair = { blockerId: owner.id, blockedId: other.id };
  vi.stubEnv("CURATED_WISHLIST_IDS", listId);
  const selected = async () =>
    ok(await picks(request(other.token, "?lang=en")));
  try {
    await prisma.wishlist.update({
      where: { id: listId },
      data: { reservationsEnabled: false },
    });
    expect(await selected()).toMatchObject([
      { id: listId, image: { id: imageId } },
    ]);
    expect((await art(other.token)).status).toBe(200);
    await prisma.accountBlock.create({
      data: { ...pair, sourceHash: hashToken(token) },
    });
    expect(await selected()).toEqual([]);
    expect((await list(request(other.token), parent)).status).toBe(404);
    expect((await wishes(request(other.token), parent)).status).toBe(404);
    expect((await art(other.token)).status).toBe(404);
    expect((await art(other.token, "")).status).toBe(404);
    expect((await art()).status).toBe(200);
    expect(await readGuestImage(listId, imageId, token)).toBeTruthy();
    await prisma.guestLink.update({
      where: { id: link.id },
      data: { revokedAt: new Date() },
    });
    expect(await readGuestImage(listId, imageId, token)).toBeNull();
    const booking = await prisma.reservation.create({
      data: { userId: other.id, wishId },
    });
    try {
      expect((await art(other.token)).status).toBe(200);
      expect((await art()).status).toBe(404);
      expect((await list(request(other.token), parent)).status).toBe(404);
      expect(
        (await wish(request(other.token, "?lang=en"), detail)).status,
      ).toBe(200);
    } finally {
      await prisma.reservation.delete({ where: { id: booking.id } });
    }
    expect((await art(other.token)).status).toBe(404);
  } finally {
    vi.unstubAllEnvs();
    await prisma.accountBlock.deleteMany({ where: pair });
    await prisma.guestLink.delete({ where: { id: link.id } });
    await prisma.wishlist.update({
      where: { id: listId },
      data: { reservationsEnabled: true },
    });
  }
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
  expect(await collection("favorites")).toMatchObject({
    view: "wishes",
    counts: { wishes: 1 },
    items: [
      {
        id: wishId,
        ownerUsername: owner.id,
        priceMinor: 0,
        status: "available",
      },
    ],
  });
  expect(await collection("favorites&view=lists")).toMatchObject({
    view: "lists",
    items: [],
  });
  expect(
    await collection(`browse&view=wishes&owner=${owner.id}`),
  ).toMatchObject({ items: [{ id: wishId, ownerUsername: owner.id }] });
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
    const profile = await ok(
      await person(request(undefined, `?username=${owner.id}&lang=fi`)),
    );
    expect(profile.items).toMatchObject([
      { id: listId, image: null, previewImages: [] },
    ]);
    expect(
      (await wish(request(member.token, "?lang=en&from=browse"), detail))
        .status,
    ).toBe(404);
    expect(await collection("favorites&view=wishes")).toMatchObject({
      counts: { wishes: 0 },
      items: [],
    });
    expect(
      await collection(`browse&view=wishes&owner=${owner.id}`),
    ).toMatchObject({ items: [] });
    expect((await readFavoriteCounts(other.id)).wishes).toBe(0);
    expect(await readGuestWish(listId, wishId, guest)).toBeNull();
    expect(await readGuestImage(listId, imageId, guest)).toBeNull();
    for (const token of [undefined, other.token, unverified.token]) {
      expect(
        await ok(
          await collections(
            request(token, `?source=browse&view=wishes&owner=${owner.id}`),
          ),
        ),
      ).toMatchObject({ items: [] });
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
    const saved = await collection("favorites");
    expect(saved).toMatchObject({ items: [{ id: wishId, status: "mine" }] });
    expect(JSON.stringify(saved)).not.toContain(member.id);
    expect(JSON.stringify(saved)).not.toContain(reservation.id);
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

it("limits profile changes to the verified device owner and protects concurrent edits", async () => {
  const initial = {
    previousUsername: member.id,
    previousName: null,
    previousDescription: null,
  };
  const username = `new-${randomUUID().slice(0, 12)}`;
  const change = {
    ...initial,
    name: "  Aino  ",
    username,
    description: "  Test bio  ",
  };
  function save(token?: string, patch: Record<string, unknown> = {}) {
    return saveProfile(
      new Request("https://localhost/api/v1/profile", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token && { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify({ ...change, ...patch }),
      }),
    );
  }
  for (const token of [undefined, web])
    expect((await save(token)).status).toBe(401);
  expect((await save(unverified.token)).status).toBe(403);
  for (const patch of [
    { username: "x" },
    { name: "a".repeat(81) },
    { description: "a".repeat(1001) },
    { email: "other@example.test" },
    { id: owner.id },
    { showPremiumBadge: true },
    { previousUsername: undefined },
  ])
    expect((await save(member.token, patch)).status).toBe(400);
  const duplicate = await save(member.token, { username: owner.id });
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toEqual({ error: { code: "username_taken" } });
  await updateProfile(owner.id, hashToken(web), {
    name: "Website",
    description: "",
    showPremiumBadge: false,
  });
  const ownerDraft = {
    username: owner.id,
    previousUsername: owner.id,
    description: "",
    name: "Phone",
  };
  expect((await save(owner.token, ownerDraft)).status).toBe(409);
  expect(await readProfile(owner.id)).toMatchObject({
    username: owner.id,
    name: "Website",
  });
  const simultaneous = await Promise.all(
    ["First", "Second"].map((name) =>
      save(owner.token, { ...ownerDraft, previousName: "Website", name }),
    ),
  );
  expect(simultaneous.map(({ status }) => status).sort()).toEqual([204, 409]);
  expect((await readProfile(owner.id)).name).toBe(
    simultaneous[0].status === 204 ? "First" : "Second",
  );
  const first = await save(member.token);
  expect(first.status).toBe(204);
  expect(first.headers.get("cache-control")).toContain("no-store");
  expect((await save(member.token)).status).toBe(204);
  const stale = await save(member.token, { description: "Overwritten" });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ error: { code: "stale_version" } });
  expect(await ok(await profile(request(member.token)))).toMatchObject({
    name: "Aino",
    description: "Test bio",
    username,
    email: `${member.id}@example.test`,
  });
  expect(await ok(await profile(request(owner.token)))).toMatchObject({
    username: owner.id,
  });
  expect(
    (
      await save(member.token, {
        previousUsername: username,
        previousName: "Aino",
        previousDescription: "Test bio",
        username: member.id,
        name: "",
        description: " ",
      })
    ).status,
  ).toBe(204);
  expect(await ok(await profile(request(member.token)))).toMatchObject({
    name: null,
    description: null,
    username: member.id,
  });
});

it("updates profile photos and exposes only active, opted-in badges on visible profiles", async () => {
  const { id, token } = actor();
  const alt = `Test avatar ${id}`;
  const input = {
    username: id,
    previousUsername: id,
    previousName: null,
    previousDescription: null,
    name: "",
    description: "",
    previousImageId: null,
    photoAction: "keep",
    previousShowPremiumBadge: false,
    showPremiumBadge: false,
  };
  const bytes = await sharp({
    create: { width: 320, height: 400, channels: 3, background: "purple" },
  })
    .png()
    .toBuffer();
  const save = (
    patch: Record<string, unknown>,
    photo?: Buffer,
    caption = alt,
  ) => {
    const data = JSON.stringify({ ...input, ...patch });
    const body = photo ? new FormData() : data;
    if (body instanceof FormData && photo) {
      body.append("profile", data);
      body.append("image", new Blob([new Uint8Array(photo)]), "photo");
      body.append("alt", caption);
    }
    return saveProfile(
      new Request("https://localhost/api/v1/profile", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          ...(photo ? {} : { "content-type": "application/json" }),
        },
        body,
      }),
    );
  };
  const extended = (req: Request) => {
    req.headers.set("X-Wishlist-Profile", "2");
    return req;
  };
  const own = async () => ok(await profile(extended(request(token))));
  const publicQuery = `?username=${id}&lang=en&page=1`;
  const page = () => person(extended(request(undefined, publicQuery)));
  const cards = async (source: string) =>
    (
      await ok(
        await collections(
          extended(
            request(
              source === "favorites" ? member.token : undefined,
              `?source=${source}&view=people&q=${id}&page=1&lang=en`,
            ),
          ),
        ),
      )
    ).items;
  async function checkBadge(visible: boolean) {
    const view = await ok(await page());
    expect(view.premiumBadge).toBe(visible);
    for (const key of ["showPremiumBadge", "premiumActive", "email", "_count"])
      expect(view).not.toHaveProperty(key);
    for (const source of ["browse", "favorites"]) {
      expect(await cards(source)).toMatchObject([
        { username: id, premiumBadge: visible, image: view.image },
      ]);
    }
  }
  await prisma.user.create({
    data: {
      id,
      username: id,
      email: `${id}@example.test`,
      emailVerified: true,
      postingRulesVersion: 1,
      postingRulesAcceptedAt: new Date(),
      favoritedBy: { create: { userId: member.id } },
      ownedLists: {
        create: {
          id,
          title: "Test avatar list",
          memberships: { create: { userId: id, role: "ADMIN" } },
        },
      },
    },
  });
  try {
    await createSession(token, id, prisma, "MOBILE");
    expect(await own()).toMatchObject({
      premiumActive: false,
      showPremiumBadge: false,
      image: null,
    });
    expect((await save({ showPremiumBadge: true })).status).toBe(403);
    expect((await save({ photoAction: "replace" })).status).toBe(400);
    expect((await save({}, bytes)).status).toBe(400);
    expect((await save({ photoAction: "replace" }, bytes, "  ")).status).toBe(
      400,
    );
    expect((await save({ photoAction: "replace" }, bytes)).status).toBe(204);
    const first = (await own()).image;
    expect(first).toMatchObject({ alt, variantWidths: [64, 128, 256] });
    const replace = { previousImageId: first.id, photoAction: "replace" };
    expect(
      (await save({ ...replace, name: "Invalid" }, Buffer.from("not a photo")))
        .status,
    ).toBe(400);
    expect(
      (
        await save(
          { ...replace, name: "Unauthorized", showPremiumBadge: true },
          bytes,
        )
      ).status,
    ).toBe(403);
    expect(await own()).toMatchObject({ name: null, image: first });
    const grant = await prisma.premiumGrant.create({
      data: {
        userId: id,
        startsAt: new Date(Date.now() - 60000),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    await checkBadge(false);
    expect(
      (await save({ ...replace, showPremiumBadge: true }, bytes)).status,
    ).toBe(204);
    const second = (await own()).image;
    expect(second.id).not.toBe(first.id);
    expect((await media(request(), context({ id: first.id }))).status).toBe(
      404,
    );
    const current = {
      previousImageId: second.id,
      previousShowPremiumBadge: true,
      showPremiumBadge: true,
    };
    expect(
      (
        await save({
          ...current,
          previousImageId: first.id,
          photoAction: "remove",
        })
      ).status,
    ).toBe(409);
    expect(
      (await save({ previousImageId: second.id, name: "Stale" })).status,
    ).toBe(409);
    expect(await own()).toMatchObject({
      image: second,
      name: null,
      showPremiumBadge: true,
      premiumActive: true,
    });
    expect(await ok(await profile(request(token)))).not.toHaveProperty(
      "showPremiumBadge",
    );
    expect(
      await ok(await person(request(undefined, publicQuery))),
    ).not.toHaveProperty("premiumBadge");
    await checkBadge(true);
    const expire = (active: boolean) =>
      prisma.premiumGrant.update({
        where: { id: grant.id },
        data: { expiresAt: new Date(Date.now() + (active ? 3600000 : -1000)) },
      });
    await expire(false);
    await checkBadge(false);
    expect(await own()).toMatchObject({
      premiumActive: false,
      showPremiumBadge: true,
    });
    await expire(true);
    await checkBadge(true);
    await prisma.wishlist.update({
      where: { id },
      data: { visibility: "PRIVATE" },
    });
    expect((await page()).status).toBe(404);
    expect(await cards("browse")).toEqual([]);
    expect(await cards("favorites")).toEqual([]);
    expect((await media(request(), context({ id: second.id }))).status).toBe(
      404,
    );
    expect(
      (await media(request(token), context({ id: second.id }))).status,
    ).toBe(200);
    await expire(false);
    expect(
      (
        await save({
          ...current,
          photoAction: "remove",
          showPremiumBadge: false,
        })
      ).status,
    ).toBe(204);
    expect(await own()).toMatchObject({ image: null, showPremiumBadge: false });
    expect(
      (await media(request(token), context({ id: second.id }))).status,
    ).toBe(404);
  } finally {
    const photos = await prisma.media.findMany({
      where: { alt, provider: "LOCAL" },
    });
    await prisma.media.deleteMany({ where: { alt, provider: "LOCAL" } });
    await prisma.wishlist.deleteMany({ where: { id, ownerId: id } });
    await prisma.user.deleteMany({ where: { id } });
    for (const photo of photos)
      for (const path of imageStoragePaths(photo))
        await mediaStorage.delete("LOCAL", path);
  }
});
