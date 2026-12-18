import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { POST as appleExchange } from "@/app/api/v1/apple/exchange/route";
import { GET as apple } from "@/app/api/v1/apple/route";
import { POST as appleStart } from "@/app/api/v1/apple/start/route";
import { GET as challenge } from "@/app/api/v1/challenge/route";
import { POST as exchange } from "@/app/api/v1/google/exchange/route";
import { GET as google } from "@/app/api/v1/google/route";
import { POST as start } from "@/app/api/v1/google/start/route";
import { GET as list } from "@/app/api/v1/lists/[listId]/route";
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
import { POST as setup } from "@/app/api/v1/password-setup/route";
import { POST as recovery } from "@/app/api/v1/recovery/route";
import { POST as register } from "@/app/api/v1/registration/route";
import { GET as reservations } from "@/app/api/v1/reservations/route";
import { DELETE as logout, GET as session } from "@/app/api/v1/session/route";
import { POST as login } from "@/app/api/v1/sessions/route";
import { POST as resend } from "@/app/api/v1/verification/resend/route";
import { POST as verify } from "@/app/api/v1/verification/route";
import { authenticate } from "@/features/auth/service/accounts";
import { hashPassword } from "@/features/password/utils/hash-and-verify";
import { readMyWishlists } from "@/features/wishlist/service/lists";
import { createSession, validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { signInResponse } from "@/mobile-api/v1/contracts";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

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
  }),
};
let ownerId: string, otherId: string;
beforeAll(async () => {
  const passwordHash = await hashPassword(password);
  const create = (account: ReturnType<typeof fixture>) =>
    prisma.user.create({
      data: { ...account, passwordHash, emailVerified: true },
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
  await prisma.wishlist.deleteMany({ where: { id: listId } });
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
async function closedRoutes(token: string) {
  const post = () => request(token, "POST", {});
  for (const result of [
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
    lookup(request(token)),
    addList(post()),
    addWish(post(), context),
    suggest(post()),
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
