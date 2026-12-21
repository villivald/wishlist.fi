import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/v1/blocks/route";
import { GET as collections } from "@/app/api/v1/collections/route";
import { GET as mobileList } from "@/app/api/v1/lists/[listId]/route";
import { GET as mobileWish } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/route";
import { GET as person } from "@/app/api/v1/people/route";
import {
  discoverLists,
  discoverUsers,
  discoverWishes,
} from "@/features/discovery/service/discovery";
import {
  readFavoriteCounts,
  readFavoriteIds,
  setFavorite,
} from "@/features/favorites/service/favorites";
import { setBlock as submit } from "@/features/moderation/actions/blocks";
import { profileReference } from "@/features/moderation/profile-reference";
import { changeBlock, readBlocks } from "@/features/moderation/service/blocks";
import {
  isGroupEmailCurrent,
  queueGroupEmailInvitation,
} from "@/features/reservation/service/group-emails";
import {
  inviteToReservation,
  readGroupInvitations,
  readReservationGroup,
  removeReservationParticipant,
  respondToReservation,
  searchGroupPeople,
  transferReservation,
} from "@/features/reservation/service/groups";
import {
  cancelReservation,
  readMyReservations,
  reserveWish,
} from "@/features/reservation/service/reservations";
import { deliverInvitations } from "@/features/sharing/service/delivery";
import {
  acceptInvitation,
  inviteMember,
  readInvitation,
} from "@/features/sharing/service/invitations";
import {
  removeMember,
  transferOwnership,
} from "@/features/sharing/service/members";
import { readSharing } from "@/features/sharing/service/queries";
import { transferWishes } from "@/features/wish/service/transfer";
import { readWish } from "@/features/wish/service/wishes";
import {
  readMyWishlists,
  readWishlist,
} from "@/features/wishlist/service/lists";
import { createSession } from "@/lib/lucia";
import { prisma as db } from "@/lib/prisma";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

assertTestDatabase(process.env);
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/actions/get-auth", () => ({ getAuth: auth }));
const profile = (username: string) => ({
  action: "block",
  kind: "profile",
  username,
  targetId: profileReference(username, username),
});
const email = (id: string) => id + "@example.test";
const phone = generateRandomToken(),
  web = generateRandomToken();
const request = (input?: unknown, token = phone) =>
  new Request("https://localhost/api/v1/blocks", {
    method: input ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: input ? JSON.stringify(input) : undefined,
  });
let alice: string,
  bob: string,
  admin: string,
  list: string,
  other: string,
  third: string,
  group: string,
  session: string,
  adminSession: string;
const send = (to: string, caller = alice, key = session, which = list) =>
  inviteMember(caller, key, which, { email: email(to), role: "MEMBER" });
function setBlock(input: Record<string, string>) {
  const fields = new FormData();
  for (const [key, value] of Object.entries(input)) fields.set(key, value);
  return submit(fields);
}
const block = () => setBlock(profile(bob));
const mine = () => readBlocks(alice, session);
const unblock = async () => {
  const id = (await mine())!.accounts[0].id;
  expect(await setBlock({ action: "unblock", id })).toBe("saved");
  return id;
};
beforeEach(async () => {
  alice = randomUUID();
  bob = randomUUID();
  admin = randomUUID();
  list = randomUUID();
  other = randomUUID();
  third = randomUUID();
  group = randomUUID();
  for (const [id, listId] of [
    [alice, list],
    [bob, other],
    [admin, third],
  ]) {
    await db.user.create({
      data: {
        id,
        email: email(id),
        username: id,
        postingRulesVersion: 1,
        postingRulesAcceptedAt: new Date(),
        emailVerified: true,
        premiumGrants: {
          create: {
            startsAt: new Date(Date.now() - 10000),
            expiresAt: new Date(Date.now() + 3600000),
          },
        },
        ownedLists: {
          create: {
            id: listId,
            title: "Test list",
            reservationsEnabled: true,
            memberships: { create: { role: "ADMIN", userId: id } },
          },
        },
      },
    });
  }
  await db.wish.create({
    data: {
      title: "Gift",
      wishlistId: third,
      reservations: {
        create: { id: group, userId: alice, groupEnabled: true },
      },
    },
  });
  const current = await createSession(web, alice);
  session = current.id;
  auth.mockResolvedValue({
    session: current,
    user: { id: alice, emailVerified: true },
  });
  adminSession = (await createSession(generateRandomToken(), admin)).id;
  await createSession(phone, alice, db, "MOBILE");
});
afterEach(async () => {
  await db.wishlist.deleteMany({ where: { id: { in: [list, other, third] } } });
  await db.user.deleteMany({ where: { id: { in: [alice, bob, admin] } } });
});
afterAll(() => db.$disconnect());

const device = (query = "") =>
  new Request("https://localhost/api/v1/test" + query, {
    headers: { authorization: `Bearer ${phone}` },
  });
const filtered = async (filters: string) => {
  const response = await collections(device("?page=1&lang=en&" + filters));
  expect(response.status).toBe(200);
  return response.json();
};
it("filters both directions before search, counts, suggestions and favorites, without deleting saves", async () => {
  const wish = await db.wish.create({
    data: { wishlistId: other, title: "Tea" },
  });
  const targets = [
    ["list", other],
    ["person", bob],
    ["wish", wish.id],
  ] as const;
  for (const [kind, targetId] of targets)
    await setFavorite(alice, { kind, targetId, saved: true });
  const saved = { people: 1, lists: 1, wishes: 1 };
  expect(await readFavoriteCounts(alice)).toEqual(saved);
  const profileRequest = () =>
    person(device(`?username=${bob}&lang=fi&page=1`));
  expect((await profileRequest()).status).toBe(200);
  expect(await block()).toBe("saved");
  for (const [viewer, owner] of [
    [alice, bob],
    [bob, alice],
  ]) {
    expect((await discoverLists({ owner }, viewer)).lists).toEqual([]);
    expect(
      (await discoverUsers({ q: owner, sort: "title" }, viewer)).users,
    ).toEqual([]);
  }
  expect((await discoverWishes({ owner: bob }, alice)).wishes).toEqual([]);
  expect((await discoverLists({ owner: bob }, null)).lists).toHaveLength(1);
  expect((await discoverLists({ owner: admin }, alice)).lists).toHaveLength(1);
  expect((await profileRequest()).status).toBe(404);
  for (const source of ["browse", "favorites"]) {
    for (const view of ["people", "lists", "wishes"]) {
      const path = `source=${source}&view=${view}&q=${bob}`;
      expect(await filtered(path + "&sort=title")).toMatchObject({ items: [] });
      expect(await filtered(path + "&mode=count")).toEqual({ total: 0 });
      if (view !== "people")
        expect(await filtered(path + "&mode=owners")).toEqual([]);
    }
  }
  expect(await readFavoriteCounts(alice)).toEqual({
    people: 0,
    lists: 0,
    wishes: 0,
  });
  for (const [kind, targetId] of targets) {
    expect(await readFavoriteIds(alice, kind, [targetId])).toEqual([]);
    await expect(
      setFavorite(alice, { kind, targetId, saved: true }),
    ).rejects.toThrow(/unavailable/);
  }
  await unblock();
  expect(await readFavoriteCounts(alice)).toEqual(saved);
  expect((await profileRequest()).status).toBe(200);
  expect(
    await filtered("source=favorites&view=people&sort=title"),
  ).toMatchObject({ items: [{ username: bob }] });
});

it("keeps just the committed wish, including its group, until cancellation", async () => {
  const wish = await db.wish.create({
    data: {
      wishlistId: other,
      title: "Tea",
      reservations: { create: { userId: alice, groupEnabled: true } },
    },
    select: { id: true, reservations: true },
  });
  const another = await db.wish.create({
    data: { wishlistId: other, title: "Coffee" },
  });
  const booking = wish.reservations[0].id;
  const details = () =>
    mobileWish(device("?lang=en"), {
      params: Promise.resolve({ listId: other, wishId: wish.id }),
    });
  expect(await block()).toBe("saved");
  expect(await readWishlist(other, alice)).toBeNull();
  expect(await readWish(other, another.id, alice)).toBeNull();
  expect(await readWish(other, wish.id, alice)).toMatchObject({
    canOpenList: false,
    isReservedByYou: true,
    canInteract: false,
  });
  expect(
    (await readMyReservations(alice)).reservations.map((r) => r.id),
  ).toContain(booking);
  expect(await readReservationGroup(alice, booking)).toBeTruthy();
  expect(await readReservationGroup(bob, booking)).toBeNull();
  const response = await details();
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Wishlist-Access")).toBe("wish-only");
  expect(await response.json()).toMatchObject({
    id: wish.id,
    reservation: { state: "group" },
  });
  await expect(
    transferWishes(
      alice,
      other,
      wish.id,
      "copy",
      [[list, "PUBLIC"]],
      randomUUID(),
    ),
  ).rejects.toThrow(/unavailable/);
  await cancelReservation(alice, other, wish.id, booking);
  expect((await details()).status).toBe(404);
  expect(await readWish(other, wish.id, null)).toBeTruthy();
});

it("keeps shared rights separate from discovery, saves and new reservations", async () => {
  const { id } = await db.wish.create({
    data: { wishlistId: other, title: "Shared wish" },
  });
  await db.membership.create({
    data: { wishlistId: other, userId: alice, role: "MEMBER" },
  });
  await setFavorite(alice, { kind: "list", targetId: other, saved: true });
  expect(await block()).toBe("saved");
  const shared = () =>
    mobileList(device("?lang=en"), {
      params: Promise.resolve({ listId: other }),
    });
  expect(
    (await readMyWishlists(alice, 1, true)).lists.map((row) => row.id),
  ).toContain(other);
  expect(await (await shared()).json()).toMatchObject({
    id: other,
    owner: null,
    canManage: false,
  });
  expect(
    (
      await mobileList(device("?lang=en&from=browse"), {
        params: Promise.resolve({ listId: other }),
      })
    ).status,
  ).toBe(404);
  expect(await readWish(other, id, alice)).toMatchObject({
    canOpenList: true,
    canReserve: false,
    canManage: false,
  });
  expect((await readFavoriteCounts(alice)).lists).toBe(0);
  await expect(reserveWish(alice, other, id)).rejects.toThrow(/no longer/);
  await db.wishlist.update({
    where: { id: other },
    data: { publication: "DRAFT" },
  });
  expect((await shared()).status).toBe(404);
  await db.membership.updateMany({
    where: { wishlistId: other, userId: alice },
    data: { role: "ADMIN" },
  });
  expect(await readWishlist(other, alice)).toMatchObject({ canManage: true });
  await db.membership.deleteMany({
    where: { wishlistId: other, userId: alice },
  });
  await unblock();
  expect(await readWishlist(other, alice)).toBeNull();
  expect((await readFavoriteCounts(alice)).lists).toBe(0);
});

it("checks access for a new group member without exposing a blocked list via a third person", async () => {
  const booking = await db.reservation.create({
    data: {
      user: { connect: { id: admin } },
      groupEnabled: true,
      wish: { create: { wishlistId: other, title: "Tea" } },
    },
  });
  await db.membership.create({
    data: { wishlistId: other, userId: alice, role: "MEMBER" },
  });
  await inviteToReservation(admin, booking.id, alice);
  expect(await readReservationGroup(alice, booking.id)).toMatchObject({
    pending: true,
  });
  expect(await block()).toBe("saved");
  expect(await readReservationGroup(alice, booking.id)).toBeNull();
  await expect(respondToReservation(alice, booking.id, true)).rejects.toThrow();
  expect(
    (await readMyReservations(alice)).reservations.map((r) => r.id),
  ).not.toContain(booking.id);
});

it("rejects forged, stale, self, unverified and wrong-channel requests", async () => {
  expect((await GET(request(undefined, web))).status).toBe(401);
  expect(
    (await POST(request({ ...profile(bob), blockerId: admin }))).status,
  ).toBe(400);
  expect((await POST(request(profile(alice)))).status).toBe(404);
  expect(await changeBlock(bob, session, profile(alice))).toBe("expired");
  await db.user.update({
    where: { id: bob },
    data: { username: "updated-" + bob.slice(0, 7) },
  });
  expect(await block()).toBe("unavailable");
  await db.user.update({
    where: { id: alice },
    data: { emailVerified: false },
  });
  expect((await GET(request())).status).toBe(403);
  expect(await block()).toBe("unavailable");
  expect(await db.accountBlock.count({ where: { blockerId: alice } })).toBe(0);
});

it("shares only outgoing blocks across devices, protects the other direction and survives retries", async () => {
  const calls = await Promise.all([POST(request(profile(bob))), block()]);
  expect(calls[0].status).toBe(204);
  expect(calls[1]).toBe("saved");
  const page = await mine();
  expect(page?.accounts).toHaveLength(1);
  const id = page!.accounts[0].id;
  expect(await (await GET(request())).json()).toEqual({
    accounts: [{ id, username: bob }],
    more: false,
  });
  const key = (await createSession(generateRandomToken(), bob)).id;
  expect(await readBlocks(bob, key)).toEqual({ accounts: [], more: false });
  expect(await changeBlock(bob, key, { action: "unblock", id })).toBe("saved");
  expect((await mine())?.accounts).toHaveLength(1);
  expect(await changeBlock(bob, key, profile(alice))).toBe("saved");
  await unblock();
  await expect(send(bob)).rejects.toThrow();
  expect(await block()).toBe("saved");
  expect((await POST(request({ action: "unblock", id }))).status).toBe(204);
  expect((await mine())?.accounts).toHaveLength(1);
});

it("blocks a nonpublic sender from the invitation and permanently closes both directions and queued links", async () => {
  const key = (await createSession(generateRandomToken(), bob)).id;
  const outgoing = await send(bob);
  const incoming = await send(alice, bob, key, other);
  await db.wishlist.update({
    where: { id: other },
    data: { visibility: "PRIVATE" },
  });
  expect(await block()).toBe("unavailable");
  const target = {
    action: "block",
    kind: "invitation",
    targetId: incoming.id,
    username: bob,
  };
  expect(await setBlock({ ...target, username: admin })).toBe("unavailable");
  expect(await setBlock(target)).toBe("saved");
  expect(await setBlock(target)).toBe("saved");
  for (const [id, recipient] of [
    [outgoing.id, bob],
    [incoming.id, alice],
  ]) {
    expect(await readInvitation(id, recipient)).toBeNull();
    expect(await deliverInvitations(id)).toMatchObject({ sent: 0 });
  }
  await expect(send(alice, bob, key, other)).rejects.toThrow();
  await expect(acceptInvitation(bob, key, outgoing.id)).rejects.toThrow();
  await unblock();
  expect(await readInvitation(incoming.id, alice)).toBeNull();
  expect((await send(bob)).id).not.toBe(outgoing.id);
});

it("guards an owner's list against indirect invitations, picker shortcuts and hidden-list publication", async () => {
  await db.membership.create({
    data: { role: "ADMIN", userId: admin, wishlistId: list },
  });
  await db.favoritePerson.create({ data: { userId: admin, personId: bob } });
  const invitation = await send(bob, admin, adminSession);
  await block();
  expect(await readInvitation(invitation.id, bob)).toBeNull();
  expect((await readSharing(list, admin))?.favorites).toEqual([]);
  await expect(
    inviteMember(admin, adminSession, list, {
      recipientId: bob,
      role: "MEMBER",
    }),
  ).rejects.toThrow();
  await db.wishlist.update({
    where: { id: list },
    data: { publication: "DRAFT" },
  });
  await expect(
    inviteMember(admin, adminSession, list, {
      email: email(bob).toUpperCase(),
      role: "MEMBER",
      expectedAccess: "HIDDEN",
      shareAccess: "PRIVATE",
    }),
  ).rejects.toThrow("Unable to create");
  expect(
    (await db.wishlist.findUniqueOrThrow({ where: { id: list } })).publication,
  ).toBe("DRAFT");
  expect(await send(bob, admin, adminSession, third)).toHaveProperty("id");
});

it("preserves shared roles and safe exits while denying transfers", async () => {
  const membership = await db.membership.create({
    data: { role: "ADMIN", userId: bob, wishlistId: list },
  });
  await db.wishlist.update({
    where: { id: other },
    data: { visibility: "PRIVATE" },
  });
  expect(
    await setBlock({
      action: "block",
      kind: "membership",
      targetId: membership.id,
      username: bob,
    }),
  ).toBe("saved");
  await expect(
    transferOwnership(alice, session, list, membership.id),
  ).rejects.toThrow();
  expect((await readSharing(list, bob))?.ownerId).toBe(alice);
  expect(
    (await readSharing(list, alice))?.memberships.find((m) => m.userId === bob)
      ?.canTransfer,
  ).toBe(false);
  const key = (await createSession(generateRandomToken(), bob)).id;
  expect(await removeMember(bob, key, list, membership.id)).toEqual({
    left: true,
  });
});

it("does not allow a transfer to create a route around an existing block", async () => {
  const member = await db.membership.create({
    data: { role: "ADMIN", userId: alice, wishlistId: third },
  });
  const invite = await send(bob, admin, adminSession, third);
  await block();
  await transferOwnership(admin, adminSession, third, member.id);
  await unblock();
  expect(await readInvitation(invite.id, bob)).toBeNull();
});

it("cancels named invitations, queued mail and group picker access without touching the organizer", async () => {
  await db.favoritePerson.create({ data: { userId: alice, personId: bob } });
  expect((await searchGroupPeople(alice, group, bob)).length).toBe(1);
  await inviteToReservation(alice, group, bob);
  const invitation = (await readGroupInvitations(bob)).invitations[0];
  const mail = await db.accountEmail.findFirstOrThrow({
    where: { groupParticipantId: invitation.id },
  });
  expect(await isGroupEmailCurrent(mail)).toBe(true);
  const key = (await createSession(generateRandomToken(), bob)).id;
  expect(
    await changeBlock(bob, key, {
      action: "block",
      kind: "groupInvitation",
      targetId: invitation.id,
      username: alice,
    }),
  ).toBe("saved");
  expect(await isGroupEmailCurrent(mail)).toBe(false);
  expect(
    (await db.accountEmail.findUniqueOrThrow({ where: { id: mail.id } }))
      .canceledAt,
  ).toBeTruthy();
  expect((await readGroupInvitations(bob)).invitations).toEqual([]);
  expect(await readReservationGroup(bob, group)).toBeNull();
  expect(await searchGroupPeople(alice, group, bob)).toEqual([]);
  expect(await readReservationGroup(alice, group)).toMatchObject({
    favorites: [],
    occupied: 1,
    organizer: true,
  });
  await expect(respondToReservation(bob, group, true)).rejects.toThrow();
});

it("treats a blocked group address like an opaque decline, before and after removing a block", async () => {
  await block();
  await expect(inviteToReservation(alice, group, bob)).rejects.toThrow();
  await inviteToReservation(alice, group, { email: email(bob) });
  const invitation = (await readReservationGroup(alice, group))!.invitations[0];
  expect(invitation).toMatchObject({ person: null, email: email(bob) });
  expect(await queueGroupEmailInvitation(invitation.id)).toBeUndefined();
  await unblock();
  expect(await readReservationGroup(bob, group)).toBeNull();
  await expect(respondToReservation(bob, group, true)).rejects.toThrow();
});
it("prevents a pending email invitation being delivered or accepted after blocking", async () => {
  await inviteToReservation(alice, group, { email: email(bob) });
  const invitation = (await readReservationGroup(alice, group))!.invitations[0];
  await block();
  expect(await queueGroupEmailInvitation(invitation.id)).toBeUndefined();
  expect((await readGroupInvitations(bob)).invitations).toEqual([]);
  await unblock();
  expect(await readReservationGroup(bob, group)).toBeNull();
});

it("keeps an accepted group together and permits leaving even when a transfer is refused", async () => {
  await inviteToReservation(alice, group, bob);
  await respondToReservation(bob, group, true);
  expect(
    await setBlock({
      action: "block",
      kind: "participant",
      targetId: bob,
      username: bob,
    }),
  ).toBe("saved");
  expect((await readReservationGroup(alice, group))?.transferable).toEqual([]);
  await expect(transferReservation(alice, group, bob)).rejects.toThrow();
  expect((await readReservationGroup(bob, group))?.people).toHaveLength(2);
  await removeReservationParticipant(bob, group, bob);
  expect((await readReservationGroup(alice, group))?.size).toBe(1);
});

it("serializes concurrent list acceptance with a block", async () => {
  const invite = await send(bob);
  const key = (await createSession(generateRandomToken(), bob)).id;
  const [result, accepted] = await Promise.all([
    block(),
    acceptInvitation(bob, key, invite.id).then(
      () => true,
      () => false,
    ),
  ]);
  expect(result).toBe("saved");
  const row = await db.invitation.findUniqueOrThrow({
    where: { id: invite.id },
  });
  expect(Boolean(row.acceptedAt)).toBe(accepted);
  expect(Boolean(row.revokedAt)).toBe(!accepted);
  expect(
    await db.membership.count({ where: { wishlistId: list, userId: bob } }),
  ).toBe(accepted ? 1 : 0);
});
it("serializes concurrent group acceptance with a block", async () => {
  await inviteToReservation(alice, group, bob);
  const [result, accepted] = await Promise.all([
    block(),
    respondToReservation(bob, group, true).then(
      () => true,
      () => false,
    ),
  ]);
  expect(result).toBe("saved");
  const row = await db.reservationParticipant.findFirstOrThrow({
    where: { reservationId: group, userId: bob },
  });
  expect(row.status).toBe(accepted ? "ACCEPTED" : "REVOKED");
  expect(await readReservationGroup(alice, group)).toMatchObject({
    organizer: true,
    size: accepted ? 2 : 1,
  });
});
it("removes previous recipient suggestions and cancels unsent acceptance notices without removing a member", async () => {
  const memberKey = (await createSession(generateRandomToken(), bob)).id;
  const invite = await send(bob);
  await acceptInvitation(bob, memberKey, invite.id);
  await db.membership.create({
    data: { wishlistId: third, userId: alice, role: "ADMIN" },
  });
  expect((await readSharing(third, alice))?.previousRecipients).toEqual([
    { username: bob, email: email(bob) },
  ]);
  await block();
  expect((await readSharing(third, alice))?.previousRecipients).toEqual([]);
  const notice = await db.accountEmail.findFirstOrThrow({
    where: { userId: alice, key: { endsWith: invite.id } },
  });
  expect(notice).toMatchObject({
    canceledAt: expect.any(Date),
    text: "",
    html: "",
  });
  expect(
    await db.membership.count({ where: { wishlistId: list, userId: bob } }),
  ).toBe(1);
});

it("pages through only this account's blocks and clears them after target deletion", async () => {
  const users = Array.from({ length: 21 }, () => randomUUID());
  try {
    await db.user.createMany({
      data: users.map((id) => ({
        id,
        username: id,
        email: email(id),
        emailVerified: true,
      })),
    });
    await db.accountBlock.createMany({
      data: users.map((blockedId) => ({
        blockerId: alice,
        blockedId,
        sourceHash: "a".repeat(64),
      })),
    });
    const first = await mine();
    expect(first?.more).toBe(true);
    expect(first?.accounts).toHaveLength(20);
    const cursor = first!.accounts.at(-1)!.id;
    const next = await readBlocks(alice, session, cursor);
    expect(next?.more).toBe(false);
    expect(next?.accounts).toHaveLength(1);
    expect(
      new Set(
        [...first!.accounts, ...next!.accounts].map((row) => row.username),
      ),
    ).toEqual(new Set(users));
  } finally {
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  expect((await mine())?.accounts).toEqual([]);
});
