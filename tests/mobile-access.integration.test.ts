import "./isolated-source-limits";
import jsQR from "jsqr";
import { randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { POST as deletionApple } from "@/app/api/v1/account/deletion/apple/route";
import {
  GET as deletionReview,
  POST as deleteAccount,
} from "@/app/api/v1/account/deletion/route";
import { POST as appleExchange } from "@/app/api/v1/apple/exchange/route";
import { GET as apple } from "@/app/api/v1/apple/route";
import { POST as appleStart } from "@/app/api/v1/apple/start/route";
import { GET as blocks, POST as changeBlock } from "@/app/api/v1/blocks/route";
import { GET as challenge } from "@/app/api/v1/challenge/route";
import { GET as collections } from "@/app/api/v1/collections/route";
import { POST as changeFavorite } from "@/app/api/v1/favorites/route";
import { POST as exchange } from "@/app/api/v1/google/exchange/route";
import { GET as google } from "@/app/api/v1/google/route";
import { POST as start } from "@/app/api/v1/google/start/route";
import { POST as searchGroup } from "@/app/api/v1/groups/[reservationId]/people/route";
import {
  GET as groupRead,
  POST as changeGroup,
} from "@/app/api/v1/groups/[reservationId]/route";
import {
  GET as groupInbox,
  POST as startGroup,
} from "@/app/api/v1/groups/route";
import { POST as guest } from "@/app/api/v1/guest/route";
import {
  GET as invitation,
  POST as join,
} from "@/app/api/v1/invitations/[invitationId]/route";
import { GET as incoming } from "@/app/api/v1/invitations/route";
import { POST as leave } from "@/app/api/v1/library/leave/route";
import { GET as library } from "@/app/api/v1/library/route";
import {
  GET as links,
  POST as manageLinks,
} from "@/app/api/v1/lists/[listId]/guest-links/route";
import { GET as list } from "@/app/api/v1/lists/[listId]/route";
import {
  GET as settings,
  POST as editList,
} from "@/app/api/v1/lists/[listId]/settings/route";
import {
  GET as sharing,
  POST as manageSharing,
} from "@/app/api/v1/lists/[listId]/sharing/route";
import { POST as card } from "@/app/api/v1/lists/[listId]/sharing-card/route";
import {
  GET as reviewWish,
  POST as manageWish,
} from "@/app/api/v1/lists/[listId]/wishes/[wishId]/manage/route";
import { POST as revoke } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/reservations/[reservationId]/revoke/route";
import { DELETE as cancel } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/reservations/[reservationId]/route";
import { POST as reserve } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/reservations/route";
import { GET as wish } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/route";
import {
  GET as wishes,
  POST as addWish,
} from "@/app/api/v1/lists/[listId]/wishes/route";
import { GET as lists, POST as addList } from "@/app/api/v1/lists/route";
import { GET as media } from "@/app/api/v1/media/[id]/route";
import { POST as suggest } from "@/app/api/v1/media/suggestion/route";
import { GET as lookup } from "@/app/api/v1/operations/current/route";
import {
  GET as passwordStatus,
  POST as replacePassword,
} from "@/app/api/v1/password/route";
import { POST as setup } from "@/app/api/v1/password-setup/route";
import { GET as person } from "@/app/api/v1/people/route";
import { GET as picks } from "@/app/api/v1/picks/route";
import {
  GET as getRules,
  POST as acceptRules,
} from "@/app/api/v1/posting-rules/route";
import { POST as saveEmailLanguage } from "@/app/api/v1/preferences/route";
import {
  GET as profile,
  POST as saveProfile,
} from "@/app/api/v1/profile/route";
import { POST as recovery } from "@/app/api/v1/recovery/route";
import { POST as register } from "@/app/api/v1/registration/route";
import { POST as report } from "@/app/api/v1/reports/route";
import { GET as reservations } from "@/app/api/v1/reservations/route";
import { DELETE as logout, GET as session } from "@/app/api/v1/session/route";
import { POST as login } from "@/app/api/v1/sessions/route";
import { POST as resend } from "@/app/api/v1/verification/resend/route";
import { POST as verify } from "@/app/api/v1/verification/route";
import { authenticate } from "@/features/auth/service/accounts";
import * as mediaService from "@/features/media/service/media";
import { hashPassword } from "@/features/password/utils/hash-and-verify";
import { deliverInvitations } from "@/features/sharing/service/delivery";
import { readMyWishlists } from "@/features/wishlist/service/lists";
import { createSession, validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { signInResponse } from "@/mobile-api/v1/contracts";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

vi.mock("@/i18n/server-navigation", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/sharing/service/delivery", () => ({
  deliverInvitations: vi.fn(async () => undefined),
}));
assertTestDatabase(process.env);
const password = "Local-fixture-password!";
const fixture = () => {
  const username = randomUUID();
  return { username, email: `${username}@example.test` };
};
const owner = fixture(),
  other = fixture();
const visitorToken = generateRandomToken();
const listId = randomUUID(),
  wishId = randomUUID();
const context = {
  params: Promise.resolve({
    listId,
    wishId,
    id: randomUUID(),
    reservationId: randomUUID(),
    invitationId: randomUUID(),
  }),
};
let ownerId: string, otherId: string;
beforeAll(async () => {
  const passwordHash = await hashPassword(password);
  const create = (account: ReturnType<typeof fixture>) =>
    prisma.user.create({
      data: {
        postingRulesVersion: 1,
        postingRulesAcceptedAt: new Date(),
        ...account,
        passwordHash,
        emailVerified: true,
      },
    });
  ownerId = (await create(owner)).id;
  otherId = (await create(other)).id;
  await createSession(visitorToken, otherId, prisma, "MOBILE");
  await prisma.wishlist.create({
    data: {
      id: listId,
      title: "Local read check",
      ownerId,
      memberships: { create: { userId: ownerId, role: "ADMIN" } },
      wishes: {
        create: { id: wishId, authorId: ownerId, title: "Owner sample" },
      },
    },
  });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await prisma.wishlist.deleteMany({
    where: { owner: { email: { in: [owner.email, other.email] } } },
  });
  await prisma.user.deleteMany({
    where: { email: { in: [owner.email, other.email] } },
  });
  await prisma.$disconnect();
});
function pilot() {
  // Only settings evaluated in this process change. All requests are in-process.
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("APP_URL", "https://wishlist.fi");
  vi.stubEnv("MOBILE_API_MODE", "owner-read");
  vi.stubEnv("MOBILE_API_OWNER_ID", ownerId);
}
function request(token?: string, method = "GET", body?: unknown) {
  return new Request("https://localhost/api/v1/test", {
    method,
    headers: {
      host: "wishlist.fi",
      "Content-Type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const signin = (email: string) =>
  login(request(undefined, "POST", { email, password }));
async function ownerLogin() {
  const response = await signin(owner.email);
  expect(response.status).toBe(201);
  return signInResponse.parse(await response.json()).token;
}
function excludedOwnerRoutes(token: string) {
  const post = () => request(token, "POST", {});
  return [
    saveProfile(post()),
    saveEmailLanguage(post()),
    passwordStatus(request(token)),
    replacePassword(post()),
    challenge(request()),
    apple(request(token)),
    appleStart(post()),
    appleExchange(post()),
    google(request(token)),
    start(post()),
    exchange(post()),
    setup(post()),
    recovery(post()),
    register(post()),
    resend(post()),
    verify(post()),
    guest(post()),
    deletionReview(request(token)),
    deleteAccount(post()),
    deletionApple(post()),
  ];
}
async function closedRoutes(token: string, creation = false) {
  const post = () => request(token, "POST", {});
  const extended = () =>
    new Request("https://localhost/api/v1/test?lang=fi", {
      headers: request(token).headers,
    });
  for (const response of [
    await list(extended(), context),
    await wish(extended(), context),
  ])
    expect(response.status).toBe(process.env.MOBILE_API_MODE ? 400 : 404);
  for (const result of [
    ...excludedOwnerRoutes(token),
    picks(request(token)),
    person(request(token)),
    collections(request(token)),
    collections(
      new Request("https://localhost/api/v1/collections?source=browse", {
        headers: { host: "wishlist.fi" },
      }),
    ),
    library(request(token)),
    settings(request(token), context),
    editList(post(), context),
    reviewWish(request(token), context),
    manageWish(post(), context),
    leave(post()),
    profile(request(token)),
    report(post()),
    blocks(request(token)),
    changeBlock(post()),
    getRules(request(token)),
    acceptRules(post()),
    ...(creation
      ? []
      : [lookup(request(token)), addList(post()), addWish(post(), context)]),
    suggest(post()),
    links(request(token), context),
    manageLinks(post(), context),
    card(post(), context),
    sharing(request(token), context),
    groupInbox(request(token)),
    startGroup(post()),
    groupRead(request(token), context),
    changeGroup(post(), context),
    searchGroup(post(), context),
    manageSharing(post(), context),
    incoming(request(token)),
    invitation(request(token), context),
    join(post(), context),
    changeFavorite(post()),
    revoke(post(), context),
    reserve(post(), context),
    cancel(request(token, "DELETE"), context),
  ]) {
    const response = await result;
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: { code: "not_found" } });
  }
}
async function denyReads(status: number, token?: string) {
  const get = () => request(token);
  for (const result of [
    session(get()),
    lists(get()),
    list(get(), context),
    wishes(get(), context),
    wish(get(), context),
    reservations(get()),
    media(get(), context),
    logout(request(token, "DELETE")),
  ]) {
    const response = await result;
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
      error: { code: status === 404 ? "not_found" : "session_required" },
    });
  }
}
it("keeps all mobile routes closed by default while web login and lists still work", async () => {
  vi.stubEnv("MOBILE_API_MODE", undefined);
  expect((await signin(owner.email)).status).toBe(404);
  await closedRoutes(visitorToken);
  await denyReads(404, visitorToken);
  const web = await authenticate(owner.email, password);
  expect((await validateSession(web.token)).user?.id).toBe(ownerId);
  expect((await readMyWishlists(ownerId, 1)).lists.map((l) => l.id)).toContain(
    listId,
  );
});
it("issues only verified owner sessions, with the same refusal for valid non-owner credentials", async () => {
  pilot();
  const count = () =>
    prisma.session.count({
      where: { channel: "MOBILE", userId: { in: [ownerId, otherId] } },
    });
  const before = await count();
  for (const email of [other.email, fixture().email]) {
    const response = await signin(email);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "invalid_credentials" },
    });
  }
  await prisma.user.update({
    where: { id: ownerId },
    data: { emailVerified: false },
  });
  try {
    expect((await signin(owner.email)).status).toBe(401);
  } finally {
    await prisma.user.update({
      where: { id: ownerId },
      data: { emailVerified: true },
    });
  }
  expect(await count()).toBe(before);
});
it("checks existing sessions on each read and logout, including public details and images", async () => {
  pilot();
  const token = await ownerLogin();
  const web = await authenticate(owner.email, password);
  const alias = request(token);
  alias.headers.set("host", "old-deployment.example.test");
  alias.headers.set("x-forwarded-host", "wishlist.fi");
  expect((await lists(alias)).status).toBe(404);
  for (const invalid of [undefined, web.token, visitorToken, "invalid"])
    await denyReads(401, invalid);
  await closedRoutes(token);
  for (const response of [
    session(request(token)),
    lists(request(token)),
    list(request(token), context),
    wishes(request(token), context),
    wish(request(token), context),
    reservations(request(token)),
  ])
    expect((await response).status).toBe(200);
  vi.stubEnv("MOBILE_API_OWNER_ID", otherId);
  await denyReads(401, token);
  vi.stubEnv("MOBILE_API_OWNER_ID", ownerId);
  vi.stubEnv("MOBILE_API_MODE", "off");
  await denyReads(404, token);
  expect((await validateSession(web.token)).user?.id).toBe(ownerId);
  vi.stubEnv("MOBILE_API_MODE", "owner-read");
  expect((await logout(request(token, "DELETE"))).status).toBe(204);
  await denyReads(401, token);
  expect((await validateSession(web.token)).user?.id).toBe(ownerId);
});

it("revokes pilot access without clearing browser sessions or another account's credentials", async () => {
  pilot();
  const token = await ownerLogin();
  const web = await authenticate(owner.email, password);
  await prisma.user.update({
    where: { id: ownerId },
    data: { emailVerified: false },
  });
  try {
    await denyReads(401, token);
  } finally {
    await prisma.user.update({
      where: { id: ownerId },
      data: { emailVerified: true },
    });
  }
  vi.stubEnv("MOBILE_API_MODE", "off");
  await prisma.session.deleteMany({
    where: { channel: "MOBILE", userId: ownerId },
  });
  vi.stubEnv("MOBILE_API_MODE", "owner-read");
  await denyReads(401, token);
  expect((await validateSession(web.token)).user?.id).toBe(ownerId);
  expect((await validateSession(visitorToken, "MOBILE")).user?.id).toBe(
    otherId,
  );
});

const privateList = {
  title: "Private trial",
  description: "",
  access: "PRIVATE",
  reservationsEnabled: false,
};
function keyed(token: string, body?: unknown, key: string = randomUUID()) {
  const req = request(token, body ? "POST" : "GET", body);
  req.headers.set("idempotency-key", key);
  return req;
}
it("keeps every other action closed and requires a verified owner and Premium for private creation", async () => {
  pilot();
  vi.stubEnv("MOBILE_API_MODE", "owner-create");
  const count = () =>
    prisma.mobileOperation.count({ where: { userId: ownerId } });
  const before = await count();
  expect((await signin(other.email)).status).toBe(401);
  const token = await ownerLogin();
  await closedRoutes(token, true);
  for (const disallowed of ["", visitorToken]) {
    expect((await addList(keyed(disallowed, privateList))).status).toBe(401);
    expect((await addWish(keyed(disallowed, {}), context)).status).toBe(401);
    expect((await lookup(keyed(disallowed))).status).toBe(401);
  }
  const alias = keyed(token, privateList);
  alias.headers.set("host", "alternate.example.test");
  expect((await addList(alias)).status).toBe(404);
  for (const change of [
    { access: "PUBLIC" },
    { access: "HIDDEN" },
    { reservationsEnabled: true },
    { theme: "botanical" },
  ]) {
    expect(
      (await addList(keyed(token, { ...privateList, ...change }))).status,
    ).toBe(400);
  }
  expect((await addList(keyed(token, privateList))).status).toBe(403);
  expect(await count()).toBe(before);
});

it("limits new wishes to a fresh, unshared mobile list and keeps both saves recoverable", async () => {
  pilot();
  vi.stubEnv("MOBILE_API_MODE", "owner-create");
  const token = await ownerLogin();
  const expiresAt = new Date(Date.now() + 3600000);
  const grant = await prisma.premiumGrant.create({
    data: { userId: ownerId, startsAt: new Date(Date.now() - 1000), expiresAt },
  });
  try {
    const listKey = randomUUID(),
      wishKey = randomUUID();
    const create = () => addList(keyed(token, privateList, listKey));
    const response = await create();
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect(await (await create()).json()).toEqual({ id });
    const target = { params: Promise.resolve({ listId: id }) };
    const hint = async () =>
      (await list(request(token), target)).headers.get(
        "X-Wishlist-Owner-Create",
      );
    expect(await hint()).toBe("wish");
    const data = { title: "Lamp", price: "0", currency: "EUR" };
    const save = (key?: string) => addWish(keyed(token, data, key), target);
    const first = await save(wishKey);
    expect(first.status).toBe(201);
    const result = await first.json();
    expect(await (await save(wishKey)).json()).toEqual(result);
    for (const [key, kind] of [
      [listKey, "list"],
      [wishKey, "wish"],
    ] as const) {
      const receipt = await lookup(keyed(token, undefined, key));
      expect(await receipt.json()).toMatchObject({ kind, listId: id });
    }
    const original = await prisma.wishlist.findUniqueOrThrow({
      where: { id },
      include: { wishes: true },
    });
    expect(original).toMatchObject({
      ownerId,
      visibility: "PRIVATE",
      publication: "PUBLISHED",
      reservationsEnabled: false,
      wishes: [{ authorId: ownerId, priceMinor: 0 }],
    });
    vi.stubEnv("MOBILE_API_MODE", "owner-read");
    expect(await hint()).toBeNull();
    expect((await save()).status).toBe(404);
    expect((await lookup(keyed(token, undefined, listKey))).status).toBe(404);
    vi.stubEnv("MOBILE_API_MODE", "owner-create");
    const existing = await prisma.wishlist.create({
      data: {
        ownerId,
        title: privateList.title,
        visibility: "PRIVATE",
        reservationsEnabled: false,
        memberships: { create: { userId: ownerId, role: "ADMIN" } },
      },
    });
    expect(
      (
        await addWish(keyed(token, data), {
          params: Promise.resolve({ listId: existing.id }),
        })
      ).status,
    ).toBe(404);
    const denied = async () => {
      expect(await hint()).toBeNull();
      expect((await save()).status).toBe(404);
    };
    for (const change of [
      { visibility: "PUBLIC" },
      { publication: "DRAFT" },
      { reservationsEnabled: true },
      {
        ownerId: otherId,
        memberships: { create: { userId: otherId, role: "ADMIN" } },
      },
      { memberships: { create: { userId: otherId, role: "MEMBER" } } },
      {
        guestLinks: {
          create: {
            label: "Guest",
            tokenHash: randomBytes(32).toString("hex"),
            expiresAt,
          },
        },
      },
      {
        invitations: {
          create: {
            inviterId: ownerId,
            email: other.email,
            role: "MEMBER",
            expiresAt,
            sentAt: new Date(),
          },
        },
      },
    ] as const) {
      await prisma.wishlist.update({ where: { id }, data: change });
      await denied();
      await prisma.wishlist.update({
        where: { id },
        data: {
          ownerId,
          visibility: "PRIVATE",
          publication: "PUBLISHED",
          reservationsEnabled: false,
          memberships: { deleteMany: { userId: otherId } },
          guestLinks: { deleteMany: {} },
          invitations: { deleteMany: {} },
        },
      });
    }
    expect(await hint()).toBe("wish");
    await checkSharingDuringUpload(token, id);
    await prisma.mobileOperation.update({
      where: { userId_key: { userId: ownerId, key: listKey } },
      data: { expiresAt: new Date(0) },
    });
    await denied();
    expect(await prisma.wish.count({ where: { wishlistId: id } })).toBe(1);
    expect(
      await prisma.mobileOperation.count({ where: { userId: ownerId } }),
    ).toBe(2);
  } finally {
    await prisma.premiumGrant.delete({ where: { id: grant.id } });
  }
});

// Simulate a web change after upload authorization, before attaching the image.
// No files leave this test process.
async function checkSharingDuringUpload(token: string, listId: string) {
  const stage = vi
    .spyOn(mediaService, "stageImage")
    .mockImplementation(async () => {
      await prisma.wishlist.update({
        where: { id: listId },
        data: { visibility: "PUBLIC" },
      });
      return randomUUID();
    });
  const upload = () => {
    const data = new FormData();
    data.set("wish", JSON.stringify({ title: "Lamp with photo" }));
    data.set("alt", "Lamp");
    data.set("image", new Blob(["fixture"]), "lamp.png");
    return addWish(
      new Request("https://localhost/api/v1/test", {
        method: "POST",
        headers: {
          host: "wishlist.fi",
          authorization: `Bearer ${token}`,
          "idempotency-key": randomUUID(),
        },
        body: data,
      }),
      { params: Promise.resolve({ listId }) },
    );
  };
  try {
    expect((await upload()).status).toBe(404);
    expect((await upload()).status).toBe(404);
    expect(stage).toHaveBeenCalledTimes(1);
  } finally {
    stage.mockRestore();
    await prisma.wishlist.update({
      where: { id: listId },
      data: { visibility: "PRIVATE" },
    });
  }
}

it("limits daily use to the active owner and closes expanded actions on rollback", async () => {
  pilot();
  vi.stubEnv("MOBILE_API_MODE", "owner-daily");
  expect((await signin(other.email)).status).toBe(401);
  const token = await ownerLogin();
  for (const response of await Promise.all(excludedOwnerRoutes(token)))
    expect(response.status).toBe(404);

  function dailyReads(credential?: string, host = "wishlist.fi") {
    const get = (query = "") => {
      const headers = request(credential).headers;
      headers.set("host", host);
      return new Request("https://localhost/api/v1/test" + query, { headers });
    };
    return Promise.all([
      collections(get("?source=browse&page=1&lang=fi")),
      collections(get("?source=favorites&page=1&lang=en")),
      library(get("?page=1")),
      profile(get()),
      getRules(get()),
      blocks(get()),
      sharing(get("?members=1&pending=1"), context),
      incoming(get("?page=1")),
      groupInbox(get("?page=1")),
      settings(get(), context),
      links(get("?page=1"), context),
    ]);
  }
  for (const response of await dailyReads(token))
    expect(response.status).toBe(200);
  for (const response of await dailyReads(token, "preview.example.test"))
    expect(response.status).toBe(404);
  for (const invalid of [undefined, visitorToken, "invalid"]) {
    for (const response of await dailyReads(invalid))
      expect(response.status).toBe(401);
    const post = () => request(invalid, "POST", {});
    for (const action of [
      manageSharing(post(), context),
      manageLinks(post(), context),
      card(post(), context),
      join(post(), context),
      startGroup(post()),
      changeGroup(post(), context),
      searchGroup(post(), context),
      editList(post(), context),
      manageWish(post(), context),
      changeFavorite(post()),
      leave(post()),
      report(post()),
      changeBlock(post()),
      acceptRules(post()),
      suggest(post()),
    ])
      expect((await action).status).toBe(401);
  }
  const input = { ...privateList, access: "PUBLIC", reservationsEnabled: true };
  const key = randomUUID();
  const saved = await addList(keyed(token, input, key));
  expect(saved.status).toBe(201);
  expect(await (await addList(keyed(token, input, key))).json()).toEqual(
    await saved.json(),
  );
  expect(
    (
      await addWish(
        keyed(token, { title: "Daily sample", price: "0", currency: "EUR" }),
        context,
      )
    ).status,
  ).toBe(201);
  vi.stubEnv("MOBILE_API_MODE", "owner-create");
  for (const response of await dailyReads(token))
    expect(response.status).toBe(404);
  expect((await addList(keyed(token, input))).status).toBe(400);
  expect((await lists(request(token))).status).toBe(200);
  vi.stubEnv("MOBILE_API_MODE", "off");
  await denyReads(404, token);
});

it("uses the canonical QR and preserves invitation and reservation privacy in daily mode", async () => {
  pilot();
  vi.stubEnv("MOBILE_API_MODE", "owner-daily");
  const token = await ownerLogin();
  const post = (body: unknown) => request(token, "POST", body);
  const grant = await prisma.premiumGrant.create({
    data: {
      userId: ownerId,
      startsAt: new Date(Date.now() - 1000),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  try {
    const title = "Daily invitation";
    const created = await addList(keyed(token, { ...privateList, title }));
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const target = { params: Promise.resolve({ listId: id }) };
    const qr = { title, locale: "fi", access: "PRIVATE", sample: false };
    expect((await card(post({ ...qr, sample: true }), target)).status).toBe(
      400,
    );
    const png = await card(post(qr), target);
    expect(png.status).toBe(200);
    const { data, info } = await sharp(Buffer.from(await png.arrayBuffer()))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(
      jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data,
    ).toBe(`https://wishlist.fi/fi/lists/${id}`);
    const invite = {
      action: "invite",
      expectedAccess: "PRIVATE",
      role: "MEMBER",
      shareAccess: "KEEP",
      confirmed: true,
      email: other.email,
      locale: "fi",
    };
    expect(
      (await manageSharing(post({ ...invite, confirmed: false }), target))
        .status,
    ).toBe(400);
    expect(deliverInvitations).not.toHaveBeenCalled();
    expect((await manageSharing(post(invite), target)).status).toBe(204);
    const queued = await prisma.invitation.findFirstOrThrow({
      where: { wishlistId: id },
    });
    expect(queued).toMatchObject({
      email: other.email,
      emailInviterUsername: owner.username,
      emailListTitle: title,
      sentAt: null,
      acceptedAt: null,
    });
    expect(deliverInvitations).toHaveBeenCalledWith(queued.id);
    expect(await prisma.membership.count({ where: { wishlistId: id } })).toBe(
      1,
    );

    const list = await prisma.wishlist.create({
      data: {
        ownerId: otherId,
        title: "Other test list",
        memberships: { create: { userId: otherId, role: "ADMIN" } },
        wishes: { create: { title: "Guest gift", authorId: otherId } },
      },
      include: { wishes: true },
    });
    const booking = await startGroup(
      post({ listId: list.id, wishId: list.wishes[0].id, consent: true }),
    );
    expect(booking.status).toBe(201);
    const reservation = (await booking.json()) as { id: string };
    const notice = await prisma.accountEmail.findUniqueOrThrow({
      where: { key: `wish-reserved/${reservation.id}` },
    });
    expect(notice.recipient).toBe(other.email);
    expect(notice.text).toContain("Guest gift");
    for (const secret of [owner.username, owner.email, reservation.id]) {
      expect(notice.text).not.toContain(secret);
      expect(notice.html).not.toContain(secret);
    }
    expect(
      (
        await groupRead(request(visitorToken), {
          params: Promise.resolve({ reservationId: reservation.id }),
        })
      ).status,
    ).toBe(401);
  } finally {
    await prisma.premiumGrant.delete({ where: { id: grant.id } });
  }
});
