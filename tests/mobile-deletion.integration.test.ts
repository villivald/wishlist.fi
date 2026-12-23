import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { POST as apple } from "@/app/api/v1/account/deletion/apple/route";
import {
  GET as review,
  POST as remove,
} from "@/app/api/v1/account/deletion/route";
import { GET as readList } from "@/app/api/v1/lists/[listId]/route";
import { AppleAuthError } from "@/features/auth/service/apple";
import { claimAppleRequest } from "@/features/auth/service/apple-sessions";
import { hashPassword } from "@/features/password/utils/hash-and-verify";
import { createSession, validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
const { revoke, sync, identity } = vi.hoisted(() => ({
  revoke: vi.fn().mockResolvedValue(undefined),
  sync: vi.fn(),
  identity: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/billing/service/sync", () => ({
  syncBillingAccount: sync,
}));
vi.mock("@/features/auth/service/apple-grants", () => ({
  retryAppleRevocation: revoke,
  localAppleProvider: async (claim: (state: string) => Promise<unknown>) => ({
    async exchange({ state }: { state: string }) {
      const request = await claim(state).catch(() => {
        throw new AppleAuthError();
      });
      return {
        request,
        identity: { subject: identity() },
        encryptedGrant: "replacement",
      };
    },
  }),
}));
assertTestDatabase(process.env);
const users: string[] = [],
  lists: string[] = [],
  billing: string[] = [],
  grants: string[] = [],
  sessions: string[] = [];
afterEach(async () => {
  await prisma.appleAuthRequest.deleteMany({
    where: { sessionId: { in: sessions.splice(0) } },
  });
  await prisma.appleGrant.deleteMany({
    where: { id: { in: grants.splice(0) } },
  });
  await prisma.billingAccount.deleteMany({
    where: { id: { in: billing.splice(0) } },
  });
  await prisma.wishlist.deleteMany({ where: { id: { in: lists.splice(0) } } });
  await prisma.user.deleteMany({ where: { id: { in: users.splice(0) } } });
});
afterAll(() => prisma.$disconnect());
const password = randomUUID();
async function fixture(provider?: "google" | "apple", verified = true) {
  const id = randomUUID(),
    subject = randomUUID(),
    token = generateRandomToken(),
    web = generateRandomToken();
  users.push(id);
  await prisma.user.create({
    data: {
      id,
      email: id + "@example.test",
      username: id,
      emailVerified: verified,
      passwordHash: provider ? null : await hashPassword(password),
      ...(provider && { identities: { create: { provider, subject } } }),
    },
  });
  const session = await createSession(token, id, prisma, "MOBILE");
  sessions.push(session.id);
  await createSession(web, id, prisma);
  return { id, subject, token, web, session };
}
const request = (token?: string, body?: object) =>
  new Request("https://localhost/api/v1/account/deletion", {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(token && { authorization: "Bearer " + token }),
    },
    body: body && JSON.stringify(body),
  });
const read = async (token: string) => {
  const response = await review(request(token));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  return response.json();
};
const confirm = (
  token: string,
  impactToken: string,
  extra: object = { method: "password", password },
) => remove(request(token, { impactToken, confirmation: "DELETE", ...extra }));
it("requires a verified device, explicit phrase, current password and the original reviewed session", async () => {
  const { token, id, web } = await fixture();
  expect((await review(request())).status).toBe(401);
  expect((await review(request(web))).status).toBe(401);
  expect(
    (await review(request((await fixture(undefined, false)).token))).status,
  ).toBe(403);
  const data = await read(token);
  expect(data.method).toBe("password");
  expect(JSON.stringify(data)).not.toContain("passwordHash");
  const { impactToken } = data;
  for (const extra of [
    { confirmation: "delete" },
    { password: "" },
    { userId: id },
  ]) {
    expect(
      (
        await confirm(token, impactToken, {
          method: "password",
          password,
          ...extra,
        })
      ).status,
    ).toBe(400);
  }
  expect(
    (
      await confirm(token, impactToken, {
        method: "password",
        password: "invalid",
      })
    ).status,
  ).toBe(400);
  const other = generateRandomToken();
  await createSession(other, id, prisma, "MOBILE");
  expect((await confirm(other, impactToken)).status).toBe(409);
  expect((await validateSession(web)).user?.id).toBe(id);
  expect((await confirm(token, impactToken)).status).toBe(204);
  for (const key of [token, other])
    expect((await review(request(key))).status).toBe(401);
  expect((await validateSession(web)).user).toBeNull();
  expect((await confirm(token, impactToken)).status).toBe(401);
});
it("rechecks the successor and group roster, preserves shared wishes and denies archived links", async () => {
  const { id, token } = await fixture(),
    next = await fixture(),
    later = await fixture();
  const create = async (shared: boolean) => {
    const listId = randomUUID();
    lists.push(listId);
    await prisma.wishlist.create({
      data: {
        id: listId,
        title: shared ? "Shared" : "Archive",
        ownerId: id,
        visibility: "PRIVATE",
        memberships: {
          create: [
            { userId: id, role: "ADMIN" },
            ...(shared
              ? [
                  {
                    userId: next.id,
                    role: "ADMIN" as const,
                    joinedAt: new Date(1000),
                  },
                  {
                    userId: later.id,
                    role: "MEMBER" as const,
                    joinedAt: new Date(2000),
                  },
                ]
              : []),
          ],
        },
        wishes: { create: { id: listId, authorId: next.id, title: "Book" } },
      },
    });
    return listId;
  };
  const shared = await create(true),
    archive = await create(false);
  const before = await read(token);
  expect(before).toMatchObject({
    transferCount: 1,
    archiveCount: 1,
    membershipCount: 2,
  });
  expect(before.lists).toContainEqual({
    id: shared,
    action: "transfer",
    title: "Shared",
    successor: next.id,
  });
  await prisma.membership.updateMany({
    where: { wishlistId: shared, userId: later.id },
    data: { role: "ADMIN" },
  });
  await prisma.membership.updateMany({
    where: { wishlistId: shared, userId: next.id },
    data: { role: "MEMBER" },
  });
  expect((await confirm(token, before.impactToken)).status).toBe(409);
  const { id: booking } = await prisma.reservation.create({
    data: { userId: id, wishId: shared, groupEnabled: true },
  });
  const second = await read(token);
  expect(second.organizedCount).toBe(1);
  await prisma.reservationParticipant.create({
    data: {
      reservationId: booking,
      userId: next.id,
      inviterId: id,
      status: "ACCEPTED",
      acceptedAt: new Date(),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  expect((await confirm(token, second.impactToken)).status).toBe(409);
  expect((await confirm(token, (await read(token)).impactToken)).status).toBe(
    204,
  );
  expect(
    await prisma.wishlist.findUnique({ where: { id: shared } }),
  ).toMatchObject({ ownerId: later.id, archivedAt: null });
  expect(await prisma.wish.findUnique({ where: { id: shared } })).toMatchObject(
    { authorId: next.id, title: "Book" },
  );
  expect(
    await prisma.reservation.findUnique({ where: { id: booking } }),
  ).toMatchObject({ userId: next.id, endedAt: null });
  expect(
    await prisma.wishlist.findUnique({ where: { id: archive } }),
  ).toMatchObject({ archivedAt: expect.any(Date), ownerId: null });
  const view = (listId: string) =>
    readList(request(later.token), { params: Promise.resolve({ listId }) });
  expect((await view(shared)).status).toBe(200);
  expect((await view(archive)).status).toBe(404);
});
it("reviews private deletions, rejects stale contributions and preserves only the collaborator's wish and reservation", async () => {
  const { id, token } = await fixture(),
    other = await fixture();
  const personal = randomUUID(),
    shared = randomUUID();
  lists.push(personal, shared);
  for (const listId of [personal, shared]) {
    await prisma.wishlist.create({
      data: {
        id: listId,
        ownerId: id,
        title: "Personal title",
        titleAuthorId: id,
        memberships: {
          create: [
            { userId: id, role: "ADMIN" },
            ...(listId === shared
              ? [{ userId: other.id, role: "ADMIN" as const }]
              : []),
          ],
        },
        wishes: {
          create: {
            id: listId,
            title: "My wish",
            authorId: id,
            reservations: { create: { userId: other.id } },
          },
        },
      },
    });
  }
  const stale = await read(token);
  expect(stale).toMatchObject({
    wishCount: 2,
    deleteCount: 1,
    transferCount: 1,
    archiveCount: 0,
  });
  expect(stale.lists).toContainEqual({
    id: personal,
    title: "Personal title",
    successor: null,
    action: "delete",
  });
  const kept = await prisma.wish.create({
    data: {
      wishlistId: shared,
      title: "Another wish",
      authorId: other.id,
      reservations: { create: { userId: other.id } },
    },
  });
  expect((await confirm(token, stale.impactToken)).status).toBe(409);
  expect(await prisma.wishlist.count({ where: { ownerId: id } })).toBe(2);
  expect((await confirm(token, (await read(token)).impactToken)).status).toBe(
    204,
  );
  expect(
    await prisma.wishlist.findUnique({ where: { id: personal } }),
  ).toBeNull();
  expect(
    await prisma.wishlist.findUnique({
      where: { id: shared },
      include: { wishes: true },
    }),
  ).toMatchObject({
    title: "Wishlist",
    ownerId: other.id,
    wishes: [{ id: kept.id }],
  });
  expect(
    await prisma.reservation.findMany({ where: { userId: other.id } }),
  ).toMatchObject([{ wishId: kept.id, endedAt: null }]);
});
it("invalidates a changed plan and leaves recovery queued when cancellation is unavailable", async () => {
  const { id, token } = await fixture();
  const initial = await read(token);
  const account = randomUUID(),
    customerId = randomUUID();
  billing.push(account);
  await prisma.billingAccount.create({
    data: {
      id: account,
      userId: id,
      customerId,
      subscriptions: {
        create: {
          id: randomUUID(),
          customerId,
          status: "active",
          interval: "month",
          updatedAt: new Date(),
        },
      },
      checkouts: { create: { interval: "month", priceId: randomUUID() } },
    },
  });
  expect((await confirm(token, initial.impactToken)).status).toBe(409);
  const summary = await read(token);
  expect(summary).toMatchObject({ subscriptionCount: 1, checkoutCount: 1 });
  expect(JSON.stringify(summary)).not.toContain(customerId);
  await prisma.premiumGrant.create({
    data: {
      userId: id,
      startsAt: new Date(),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  expect((await confirm(token, summary.impactToken)).status).toBe(409);
  sync.mockRejectedValueOnce(new Error("provider offline"));
  expect((await confirm(token, (await read(token)).impactToken)).status).toBe(
    204,
  );
  expect(sync).toHaveBeenCalledWith(account);
  expect(
    await prisma.billingAccount.findUnique({
      where: { id: account },
      include: { checkouts: true },
    }),
  ).toMatchObject({
    userId: null,
    deletedAt: expect.any(Date),
    checkouts: [{ cancelRequested: true }],
  });
});
it("requires Google confirmation within five minutes on this session", async () => {
  const { token, session } = await fixture("google");
  const { impactToken } = await read(token);
  const attempt = () => confirm(token, impactToken, { method: "google" });
  expect((await attempt()).status).toBe(409);
  const mark = (time: number) =>
    prisma.session.update({
      where: { id: session.id },
      data: { googleReauthenticatedAt: new Date(time) },
    });
  await mark(Date.now() - 301000);
  expect((await attempt()).status).toBe(409);
  await mark(Date.now());
  expect((await read(token)).googleConfirmed).toBe(true);
  expect((await attempt()).status).toBe(204);
});
it("isolates Apple confirmation, checks the linked subject, consumes the proof once and queues the new grant", async () => {
  const { id, token, subject, session } = await fixture("apple");
  const grantId = randomUUID();
  grants.push(grantId);
  await prisma.appleGrant.create({
    data: { id: grantId, userId: id, ciphertext: "old", keyVersion: 1 },
  });
  const summary = await read(token);
  expect(summary.method).toBe("apple");
  const begin = async () => {
    const r = await apple(request(token, { locale: "fi" }));
    expect(r.status).toBe(201);
    const { state } = await r.json();
    return {
      method: "apple",
      state,
      identityToken: "test",
      authorizationCode: "test",
    };
  };
  const proof = await begin();
  await expect(claimAppleRequest(proof.state, session.id)).rejects.toThrow();
  identity.mockReturnValueOnce(randomUUID());
  expect((await confirm(token, summary.impactToken, proof)).status).toBe(400);
  identity.mockReturnValue(subject);
  expect((await confirm(token, summary.impactToken, proof)).status).toBe(400);
  expect(
    (await confirm(token, summary.impactToken, await begin())).status,
  ).toBe(204);
  expect(revoke).toHaveBeenCalledWith(grantId);
  expect(
    await prisma.appleGrant.findUnique({ where: { id: grantId } }),
  ).toMatchObject({ userId: null, ciphertext: "replacement" });
});
