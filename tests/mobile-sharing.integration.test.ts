import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  GET as invitation,
  POST as join,
} from "@/app/api/v1/invitations/[invitationId]/route";
import { GET as incoming } from "@/app/api/v1/invitations/route";
import {
  GET as sharing,
  POST as change,
} from "@/app/api/v1/lists/[listId]/sharing/route";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { accessDetails, incomingPage } from "@/mobile-api/v1/sharing-contracts";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
vi.mock("@/i18n/server-navigation", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/sharing/service/delivery", () => ({
  deliverInvitations: vi.fn(async () => undefined),
}));
assertTestDatabase(process.env);
function actor() {
  const id = randomUUID();
  return { id, email: `${id}@example.test`, token: generateRandomToken() };
}
const owner = actor(),
  admin = actor(),
  reader = actor(),
  other = actor(),
  unverified = actor();
const users = [owner, admin, reader, other, unverified];
const ids = users.map((u) => u.id);
beforeAll(async () => {
  await prisma.user.createMany({
    data: users.map(({ id, email }) => ({
      id,
      email,
      username: id,
      emailVerified: id !== unverified.id,
      postingRulesVersion: 1,
      postingRulesAcceptedAt: new Date(),
      locale: id === reader.id ? "fi" : "en",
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
  await prisma.wishlist.deleteMany({ where: { ownerId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});
function request(user: typeof owner, body?: unknown, query = "") {
  return new Request("https://localhost/api/v1/test" + query, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: "Bearer " + user.token,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
async function fixture(hidden = false) {
  const listId = randomUUID();
  await prisma.wishlist.create({
    data: {
      id: listId,
      title: "Secret party",
      publication: hidden ? "DRAFT" : "PUBLISHED",
      visibility: "PRIVATE",
      ownerId: owner.id,
      memberships: {
        create: [owner, admin].map((u) => ({ userId: u.id, role: "ADMIN" })),
      },
    },
  });
  const ctx = { params: Promise.resolve({ listId }) };
  const get = (user = owner, query = "") =>
    sharing(request(user, undefined, query), ctx);
  const read = async () => accessDetails.parse(await (await get()).json());
  const post = async (input: unknown, user = owner) =>
    (await change(request(user, input), ctx)).status;
  const invite = {
    action: "invite",
    expectedAccess: hidden ? "HIDDEN" : "PRIVATE",
    shareAccess: "KEEP",
    role: "MEMBER",
    confirmed: true,
    locale: "en",
  };
  const member = async (user: typeof owner) => {
    const m = (await read()).members.find((row) => row.username === user.id)!;
    return {
      membershipId: m.id,
      role: m.role,
      username: m.username,
      confirmed: true,
    };
  };
  return { listId, get, read, post, invite, member };
}
function review(invitationId: string, hidden = false) {
  const ctx = { params: Promise.resolve({ invitationId }) };
  const detail = (user = reader) => invitation(request(user), ctx);
  const accept = (user = reader, override = {}) =>
    join(
      request(user, {
        confirmed: true,
        role: "MEMBER",
        hidden,
        invitedBy: owner.id,
        ...override,
      }),
      ctx,
    );
  return { detail, accept };
}
it("keeps hidden content private and joins once after verified review", async () => {
  const { listId, get, read, post, invite } = await fixture(true);
  expect((await get(reader)).status).toBe(404);
  expect((await get(unverified)).status).toBe(403);
  expect((await get(owner, "?members=1&members=2")).status).toBe(400);
  expect(await post({ ...invite, email: reader.email, confirmed: false })).toBe(
    400,
  );
  for (let i = 0; i < 2; i++)
    expect(await post({ ...invite, email: reader.email })).toBe(204);
  const { invitations, inviteCount } = await read();
  expect(inviteCount).toBe(1);
  const id = invitations[0].id;
  const record = await prisma.invitation.findUniqueOrThrow({ where: { id } });
  expect(record.locale).toBe("fi");
  expect(record.expiresAt.getTime() - record.createdAt.getTime()).toBeCloseTo(
    7 * 86400000,
    -4,
  );
  const { detail, accept } = review(id, true);
  expect((await detail(other)).status).toBe(404);
  expect((await accept(other)).status).toBe(409);
  expect((await detail(unverified)).status).toBe(403);
  const card = await (await detail()).json();
  expect(card).toEqual({
    id,
    role: "MEMBER",
    invitedBy: owner.id,
    hidden: true,
    canAccept: true,
    expiresAt: record.expiresAt.toISOString(),
  });
  const inbox = incomingPage.parse(
    await (await incoming(request(reader))).json(),
  );
  expect(inbox.items).toContainEqual(expect.objectContaining({ id }));
  expect((await read()).memberCount).toBe(2);
  expect((await accept(reader, { hidden: false })).status).toBe(409);
  expect(await (await accept()).json()).toEqual({ listId: null });
  expect((await accept()).status).toBe(409);
  expect((await detail()).status).toBe(404);
  expect(
    await prisma.accountEmail.count({
      where: { userId: owner.id, key: { endsWith: id } },
    }),
  ).toBe(1);
  expect(
    await prisma.membership.count({
      where: { wishlistId: listId, userId: reader.id },
    }),
  ).toBe(1);
});
it("rolls back hidden access on failure and refuses stale choices and revoked invitations", async () => {
  const { read, post, invite } = await fixture(true);
  const previous = await fixture();
  await prisma.invitation.create({
    data: {
      wishlistId: previous.listId,
      inviterId: owner.id,
      email: reader.email,
      role: "MEMBER",
      expiresAt: new Date(Date.now() + 3600000),
      acceptedAt: new Date(),
    },
  });
  expect((await read()).previous).toContainEqual({
    username: reader.id,
    email: reader.email,
  });
  const publish = { ...invite, shareAccess: "PRIVATE" };
  expect(await post({ ...publish, email: admin.email })).toBe(409);
  expect((await read()).access).toBe("HIDDEN");
  expect(
    await post({ ...publish, email: reader.email, username: other.id }),
  ).toBe(409);
  expect(
    await post({ ...publish, email: reader.email, username: reader.id }),
  ).toBe(204);
  expect((await read()).access).toBe("PRIVATE");
  expect(await post({ ...invite, email: other.email })).toBe(409);
  const invitationId = (await read()).invitations[0].id;
  const { detail, accept } = review(invitationId);
  expect((await detail()).status).toBe(200);
  expect(await post({ action: "revoke", invitationId, confirmed: true })).toBe(
    204,
  );
  expect((await accept()).status).toBe(409);
  expect((await detail()).status).toBe(404);
});
it("rechecks favorite eligibility and blocks without disclosing delivery addresses", async () => {
  const { read, post, invite } = await fixture();
  await prisma.wishlist.create({
    data: {
      title: "Public",
      publication: "PUBLISHED",
      visibility: "PUBLIC",
      ownerId: other.id,
      memberships: { create: { userId: other.id, role: "ADMIN" } },
    },
  });
  const favorite = { userId: owner.id, personId: other.id };
  const input = { ...invite, recipientId: other.id, username: other.id };
  expect(await post(input)).toBe(409);
  await prisma.favoritePerson.create({ data: favorite });
  expect((await read()).favorites).toEqual([
    { id: other.id, username: other.id },
  ]);
  expect(await post({ ...input, username: reader.id })).toBe(409);
  expect(await post(input)).toBe(204);
  const data = await read();
  expect(JSON.stringify(data)).not.toContain(other.email);
  const { accept, detail } = review(data.invitations[0].id);
  const block = await prisma.accountBlock.create({
    data: {
      blockerId: other.id,
      blockedId: owner.id,
      sourceHash: "a".repeat(64),
    },
  });
  expect((await detail(other)).status).toBe(404);
  expect((await accept(other)).status).toBe(409);
  expect((await (await incoming(request(other))).json()).items).toEqual([]);
  await prisma.accountBlock.delete({ where: { id: block.id } });
});
it("revokes pending admin invitations, rechecks roles and ends dependent reservations on removal", async () => {
  const { post, member, get, read, invite, listId } = await fixture();
  const row = await member(admin);
  expect(await post({ ...invite, email: reader.email }, admin)).toBe(204);
  expect(await post({ action: "role", ...(await member(owner)) }, admin)).toBe(
    409,
  );
  const role = { action: "role", ...row };
  expect(await post(role, admin)).toBe(204);
  expect((await get(admin)).status).toBe(404);
  expect((await read()).inviteCount).toBe(0);
  expect(await post(role)).toBe(409);
  expect(await post({ ...role, role: "MEMBER" })).toBe(204);
  await prisma.wish.create({
    data: {
      wishlistId: listId,
      authorId: owner.id,
      title: "Book",
      reservations: { create: { id: listId, userId: admin.id } },
    },
  });
  const remove = { action: "remove", ...row, expectedAccess: "PRIVATE" };
  expect(await post(remove, admin)).toBe(409);
  expect(await post({ ...remove, expectedAccess: "PUBLIC" })).toBe(409);
  expect(await post(remove)).toBe(204);
  expect(
    await prisma.reservation.count({ where: { id: listId, endedAt: null } }),
  ).toBe(0);
});
it("admits a hidden admin only after the invitation review and rejects an expired invitation", async () => {
  const { post, invite, listId, get, read } = await fixture(true);
  const input = { ...invite, role: "ADMIN", email: other.email };
  expect(await post({ ...input, shareAccess: "PRIVATE" })).toBe(409);
  expect(await post(input)).toBe(204);
  const { accept } = review((await read()).invitations[0].id, true);
  expect((await accept(other)).status).toBe(409);
  expect((await get(other)).status).toBe(404);
  expect(await (await accept(other, { role: "ADMIN" })).json()).toEqual({
    listId,
  });
  expect((await get(other)).status).toBe(200);
  const expired = await prisma.invitation.create({
    data: {
      wishlistId: listId,
      inviterId: owner.id,
      email: reader.email,
      role: "MEMBER",
      createdAt: new Date(Date.now() - 8 * 86400000),
      expiresAt: new Date(Date.now() - 86400000),
    },
  });
  const old = review(expired.id, true);
  expect((await old.detail()).status).toBe(404);
  expect((await old.accept()).status).toBe(409);
  expect((await read()).invitations[0].status).toBe("expired");
});

it("requires a current eligible admin for transfer and reevaluates funding on both sides", async () => {
  const { read, post, member, invite } = await fixture();
  expect(await post({ ...invite, email: reader.email })).toBe(204);
  const { accept, detail } = review((await read()).invitations[0].id);
  const transfer = { action: "transfer", ...(await member(admin)) };
  expect(await post(transfer, admin)).toBe(409);
  expect(await post({ ...transfer, username: reader.id })).toBe(409);
  expect(await post(transfer)).toBe(204);
  expect(await read()).toMatchObject({ premium: false, owner: false });
  expect(await (await detail()).json()).toMatchObject({ canAccept: false });
  expect((await accept()).status).toBe(403);
  expect(await post({ ...invite, email: other.email })).toBe(403);
  const old = await member(owner);
  expect(await post({ action: "role", ...old }, admin)).toBe(204);
  expect(await post({ action: "role", ...old, role: "MEMBER" }, admin)).toBe(
    403,
  );
});
