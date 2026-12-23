import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { POST as search } from "@/app/api/v1/groups/[reservationId]/people/route";
import {
  GET as details,
  POST as change,
} from "@/app/api/v1/groups/[reservationId]/route";
import { GET as inbox, POST as start } from "@/app/api/v1/groups/route";
import { GET as wish } from "@/app/api/v1/lists/[listId]/wishes/[wishId]/route";
import { deliverAccountEmails } from "@/features/notifications/service/delivery";
import { queueGroupEmailInvitation } from "@/features/reservation/service/group-emails";
import { readReservationGroup } from "@/features/reservation/service/groups";
import { reserveWish } from "@/features/reservation/service/reservations";
import { createSession } from "@/lib/lucia";
import * as mail from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/mail", async (original) => ({
  ...(await original<typeof mail>()),
  deliverRenderedEmail: vi.fn(),
}));
assertTestDatabase(process.env);
function account() {
  const id = randomUUID();
  return { id, email: `${id}@example.test`, token: generateRandomToken() };
}
type Account = ReturnType<typeof account>;
const owner = account(),
  organizer = account(),
  participant = account(),
  other = account(),
  outsider = account(),
  unverified = account();
const accounts = [owner, organizer, participant, other, outsider, unverified];
beforeAll(async () => {
  await prisma.user.createMany({
    data: accounts.map(({ id, email }) => ({
      id,
      email,
      username: id,
      emailVerified: id !== unverified.id,
      locale: id === participant.id ? "fi" : "en",
      postingRulesVersion: 1,
      postingRulesAcceptedAt: new Date(),
    })),
  });
  for (const user of accounts)
    await createSession(user.token, user.id, prisma, "MOBILE");
});
afterAll(async () => {
  await prisma.wishlist.deleteMany({ where: { ownerId: owner.id } });
  await prisma.user.deleteMany({
    where: { id: { in: accounts.map((a) => a.id) } },
  });
  await prisma.$disconnect();
});
function request(a: Account, body?: object) {
  return new Request("https://localhost/api/v1/groups", {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${a.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
const context = (reservationId: string) => ({
  params: Promise.resolve({ reservationId }),
});
const read = (id: string, a = organizer) => details(request(a), context(id));
const view = async (id: string, a = organizer) => (await read(id, a)).json();
const act = (id: string, a: Account, body: object) =>
  change(request(a, body), context(id));
const confirm = (id: string, a: Account, action: string, extra: object = {}) =>
  act(id, a, { action, confirmed: true, ...extra });
const invite = (id: string, user: Account) =>
  confirm(id, organizer, "invite", { personId: user.id });
const accept = (id: string, user: Account, invitationId: string) =>
  act(id, user, { action: "accept", consent: true, invitationId });
async function fixture() {
  const listId = randomUUID(),
    wishId = randomUUID();
  await prisma.wishlist.create({
    data: {
      id: listId,
      title: "Tea",
      visibility: "PRIVATE",
      ownerId: owner.id,
      memberships: {
        create: [owner, organizer, participant, other].map((a) => ({
          userId: a.id,
          role: a === owner ? "ADMIN" : "MEMBER",
        })),
      },
      wishes: { create: { id: wishId, authorId: owner.id, title: "Cup" } },
    },
  });
  const create = (user = organizer, consent = true) =>
    start(request(user, { listId, wishId, consent }));
  const begin = async () => {
    const response = await create();
    expect(response.status).toBe(201);
    return (await response.json()).id as string;
  };
  const enabled = (reservationsEnabled: boolean) =>
    prisma.wishlist.update({
      where: { id: listId },
      data: { reservationsEnabled },
    });
  return { listId, wishId, create, begin, enabled };
}
it("requires consent, preserves the original booking on conversion and rejects stale cancellation", async () => {
  const { listId, wishId, create, enabled } = await fixture();
  expect((await create(unverified)).status).toBe(403);
  expect((await create(organizer, false)).status).toBe(400);
  expect((await create(outsider)).status).toBe(409);
  const { id } = await reserveWish(organizer.id, listId, wishId);
  expect((await create()).status).toBe(409);
  expect((await act(id, organizer, { action: "convert" })).status).toBe(400);
  await enabled(false);
  expect(
    (await act(id, organizer, { action: "convert", consent: true })).status,
  ).toBe(409);
  await enabled(true);
  expect(
    (await act(id, organizer, { action: "convert", consent: true })).status,
  ).toBe(204);
  expect(await view(id)).toMatchObject({
    role: "organizer",
    management: { occupied: 1 },
  });
  expect(await prisma.reservation.count({ where: { wishId } })).toBe(1);
  expect((await act(id, organizer, { action: "cancel" })).status).toBe(400);
  expect((await confirm(id, organizer, "cancel")).status).toBe(204);
  const replacement = (await reserveWish(organizer.id, listId, wishId)).id;
  expect((await confirm(id, organizer, "cancel")).status).toBe(404);
  expect(
    await prisma.reservation.findUnique({ where: { id: replacement } }),
  ).toMatchObject({ endedAt: null, groupEnabled: false });
});
it("restricts the picker and pending view, checks the reviewed invitation and sends localized mail once", async () => {
  const { begin, listId, wishId, enabled } = await fixture();
  const id = await begin();
  const people = (query: string, user = organizer) =>
    search(request(user, { query }), context(id));
  expect((await people("a")).status).toBe(400);
  expect(await (await people(participant.id)).json()).toEqual([
    { id: participant.id, username: participant.id, name: null, image: null },
  ]);
  for (const user of [organizer, outsider])
    expect(await (await people(user.id)).json()).toEqual([]);
  expect((await invite(id, participant)).status).toBe(204);
  expect(await (await people(participant.id)).json()).toEqual([]);
  const pending = await view(id, participant);
  expect(pending).toMatchObject({
    role: "invited",
    inviter: { username: organizer.id },
  });
  for (const key of ["people", "management", "image", "externalUrl"])
    expect(JSON.stringify(pending)).not.toContain(`"${key}"`);
  expect(
    (
      await wish(request(participant), {
        params: Promise.resolve({ listId, wishId }),
      })
    ).status,
  ).toBe(404);
  expect((await read(id, owner)).status).toBe(404);
  expect((await people(other.id, participant)).status).toBe(404);
  const invitationId = pending.invitationId;
  expect(await (await inbox(request(participant))).json()).toMatchObject({
    items: [{ reservationId: id, invitationId }],
  });
  const invitation = await prisma.accountEmail.findUniqueOrThrow({
    where: { key: `group/INVITED/${invitationId}` },
  });
  expect(invitation.text).toContain(`/fi/reservations/${id}`);
  expect(invitation.recipient).toBe(participant.email);
  expect((await deliverAccountEmails(invitation.id)).sent).toBe(1);
  expect(
    (await act(id, participant, { action: "accept", invitationId })).status,
  ).toBe(400);
  expect((await accept(id, participant, randomUUID())).status).toBe(409);
  await enabled(false);
  expect((await accept(id, participant, invitationId)).status).toBe(409);
  await enabled(true);
  const attempts = await Promise.all([
    accept(id, participant, invitationId),
    accept(id, participant, invitationId),
  ]);
  expect(attempts.map((r) => r.status).sort()).toEqual([204, 409]);
  expect(
    (await confirm(id, organizer, "withdraw", { invitationId })).status,
  ).toBe(404);
  expect(await view(id, participant)).toMatchObject({
    role: "participant",
    management: null,
  });
  expect((await readReservationGroup(organizer.id, id))?.size).toBe(2);
  expect((await confirm(id, participant, "cancel")).status).toBe(404);
  const joined = await prisma.accountEmail.findUniqueOrThrow({
    where: { key: `group/ACCEPTED/${invitationId}` },
  });
  expect(joined.text).toContain(`/en/reservations/${id}`);
  expect(joined.recipient).toBe(organizer.email);
  expect(joined.text).toContain(participant.id);
  expect(joined.text).not.toContain(participant.email);
  expect(invitation.text).toContain(organizer.id);
  expect(invitation.text).not.toContain(organizer.email);
  expect((await deliverAccountEmails(joined.id)).sent).toBe(1);
  expect((await deliverAccountEmails(joined.id)).sent).toBe(0);
  expect((await confirm(id, organizer, "leave")).status).toBe(409);
  expect(
    (await confirm(id, organizer, "remove", { personId: participant.id }))
      .status,
  ).toBe(204);
  expect((await read(id, participant)).status).toBe(404);
});
it("keeps matched, unknown, ineligible and declined addresses private until cancellation or expiry", async () => {
  const id = await (await fixture()).begin();
  for (const email of [
    participant.email,
    outsider.email,
    "nobody@example.test",
  ]) {
    expect((await confirm(id, organizer, "email", { email })).status).toBe(204);
  }
  const before = (await view(id)).management;
  expect(before.occupied).toBe(4);
  for (const invitation of before.invitations) {
    expect(invitation.person).toBeNull();
    const queued = await queueGroupEmailInvitation(invitation.id);
    expect(!!queued).toBe(invitation.email === participant.email);
  }
  const { invitationId } = await view(id, participant);
  expect(
    (await confirm(id, participant, "decline", { invitationId })).status,
  ).toBe(204);
  expect((await view(id)).management).toEqual(before);
  expect((await read(id, participant)).status).toBe(404);
  expect(
    (await confirm(id, organizer, "withdraw", { invitationId })).status,
  ).toBe(204);
  expect((await view(id)).management.occupied).toBe(3);
});
it("serializes invitations competing for the last place and frees expired invitations", async () => {
  const id = await (await fixture()).begin();
  const send = (n: number) =>
    confirm(id, organizer, "email", { email: `slot${n}@example.test` });
  for (let i = 0; i < 8; i++) expect((await send(i)).status).toBe(204);
  const attempts = await Promise.all([send(8), send(9)]);
  expect(attempts.map((r) => r.status).sort()).toEqual([204, 409]);
  const { management } = await view(id);
  expect(management.occupied).toBe(10);
  const first = management.invitations[0];
  expect(
    Math.abs(Date.parse(first.expiresAt) - Date.now() - 7 * 86400000),
  ).toBeLessThan(60000);
  await prisma.reservationParticipant.update({
    where: { id: first.id },
    data: {
      expiresAt: new Date(Date.now() - 1000),
      createdAt: new Date(Date.now() - 86400000),
    },
  });
  expect((await send(10)).status).toBe(204);
});
it("transfers coordination, retires pending messages and lets the former organizer leave", async () => {
  const id = await (await fixture()).begin();
  await invite(id, other);
  const target = { personId: other.id };
  expect((await confirm(id, organizer, "transfer", target)).status).toBe(409);
  const accepted = (await view(id, other)).invitationId;
  await accept(id, other, accepted);
  await invite(id, participant);
  const { invitationId } = await view(id, participant);
  expect((await confirm(id, organizer, "transfer", target)).status).toBe(204);
  const stale = await prisma.accountEmail.findUniqueOrThrow({
    where: { key: `group/INVITED/${invitationId}` },
  });
  expect((await deliverAccountEmails(stale.id)).canceled).toBe(1);
  expect((await read(id, participant)).status).toBe(404);
  expect((await view(id, other)).role).toBe("organizer");
  expect((await confirm(id, organizer, "leave")).status).toBe(204);
  expect((await read(id, organizer)).status).toBe(404);
  expect((await confirm(id, other, "cancel")).status).toBe(204);
});
it("reconciles membership loss and never revives a group when access returns", async () => {
  const { listId, begin } = await fixture();
  const id = await begin();
  await invite(id, other);
  await accept(id, other, (await view(id, other)).invitationId);
  await invite(id, participant);
  const remove = (a: Account) =>
    prisma.membership.delete({
      where: { wishlistId_userId: { wishlistId: listId, userId: a.id } },
    });
  await remove(organizer);
  expect((await view(id, other)).role).toBe("organizer");
  expect((await read(id, participant)).status).toBe(404);
  await remove(other);
  await prisma.membership.create({
    data: { wishlistId: listId, userId: other.id },
  });
  expect((await read(id, other)).status).toBe(404);
});

it("rechecks favorites, distinguishes a withdrawal from removal, and ends access for everyone on cancellation", async () => {
  const { create, listId, wishId } = await fixture();
  await prisma.wishlist.update({
    where: { id: listId },
    data: { visibility: "PUBLIC" },
  });
  await prisma.favoritePerson.create({
    data: { userId: other.id, personId: owner.id },
  });
  const response = await create(other);
  expect(response.status).toBe(201);
  const { id } = await response.json();
  const management = async () => (await view(id, other)).management;
  expect((await management()).favorites).toMatchObject([{ id: owner.id }]);
  const send = (person: Account) =>
    confirm(id, other, "invite", { personId: person.id });
  expect((await send(owner)).status).toBe(204);
  expect((await management()).favorites).toEqual([]);
  const invitationId = (await view(id, owner)).invitationId;
  expect(
    (await confirm(id, other, "remove", { personId: owner.id })).status,
  ).toBe(409);
  expect((await confirm(id, other, "withdraw", { invitationId })).status).toBe(
    204,
  );
  expect((await accept(id, owner, invitationId)).status).toBe(409);
  expect((await send(participant)).status).toBe(204);
  expect(
    (await accept(id, participant, (await view(id, participant)).invitationId))
      .status,
  ).toBe(204);
  expect((await send(organizer)).status).toBe(204);
  const pending = (await view(id, organizer)).invitationId;
  expect((await confirm(id, other, "cancel")).status).toBe(204);
  for (const person of [other, participant, organizer]) {
    expect((await read(id, person)).status).toBe(404);
  }
  expect((await accept(id, organizer, pending)).status).toBe(409);
  expect(
    await prisma.reservation.count({ where: { wishId, endedAt: null } }),
  ).toBe(0);
  expect((await create(owner)).status).toBe(201);
});
