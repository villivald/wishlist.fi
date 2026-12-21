import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET as profile } from "@/app/api/v1/people/route";
import { POST } from "@/app/api/v1/reports/route";
import { sendReport as sendForm } from "@/features/moderation/actions/report";
import type { ReportInput } from "@/features/moderation/report";
import { createSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { generateRandomToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

assertTestDatabase(process.env);
function sendReport(input: ReportInput) {
  const fields = new FormData();
  for (const [key, value] of Object.entries(input)) fields.set(key, value);
  return sendForm(fields);
}
const owner = randomUUID(),
  reader = randomUUID(),
  other = randomUUID(),
  unverified = randomUUID();
const users = [owner, reader, other, unverified];
const token = generateRandomToken(),
  web = generateRandomToken(),
  unverifiedToken = generateRandomToken(),
  otherToken = generateRandomToken();
const list = randomUUID(),
  wish = randomUUID(),
  image = randomUUID(),
  invitation = randomUUID(),
  groupInvitation = randomUUID();
const email = reader + "@example.test";
const expiresAt = new Date(Date.now() + 3600000);
const webAuth = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/actions/get-auth", () => ({ getAuth: webAuth }));
const input: ReportInput = {
  kind: "list",
  targetId: list,
  reason: "spam",
  note: "Review this item",
};
const post = (fields: unknown, credential = token) =>
  POST(
    new Request("https://localhost/api/v1/reports", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + credential,
      },
      body: JSON.stringify(fields),
    }),
  );
const reports = () =>
  prisma.contentReport.findMany({ where: { reporterId: reader } });
beforeAll(async () => {
  await prisma.user.createMany({
    data: users.map((id) => ({
      id,
      username: id,
      email: id + "@example.test",
      emailVerified: id !== unverified,
    })),
  });
  for (const [key, id] of [
    [token, reader],
    [otherToken, other],
    [unverifiedToken, unverified],
  ])
    await createSession(key, id, prisma, "MOBILE");
  const session = await createSession(web, reader);
  webAuth.mockResolvedValue({
    session,
    user: { id: reader, emailVerified: true },
  });
  await prisma.wishlist.create({
    data: {
      id: list,
      ownerId: owner,
      title: "Report check",
      memberships: { create: [{ userId: owner, role: "ADMIN" }] },
      invitations: {
        create: {
          id: invitation,
          email,
          inviterId: owner,
          role: "MEMBER",
          expiresAt,
        },
      },
      wishes: {
        create: [
          {
            id: wish,
            title: "Example",
            image: {
              create: {
                id: image,
                provider: "LOCAL",
                state: "READY",
                pathname: image,
                alt: "Sample",
                bytes: 1,
                width: 1,
                height: 1,
                cleanupAfter: expiresAt,
              },
            },
          },
          {
            title: "Group",
            reservations: {
              create: {
                groupEnabled: true,
                userId: owner,
                participants: {
                  create: {
                    id: groupInvitation,
                    inviterId: owner,
                    userId: reader,
                    expiresAt,
                  },
                },
              },
            },
          },
        ],
      },
    },
  });
});
afterAll(async () => {
  await prisma.contentReport.deleteMany({
    where: { reporterId: { in: users } },
  });
  await prisma.media.deleteMany({ where: { id: image } });
  await prisma.wishlist.deleteMany({ where: { id: list } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});
it("requires a verified account, the correct session channel and a strict bounded request", async () => {
  expect((await post(input, web)).status).toBe(401);
  expect((await post(input, unverifiedToken)).status).toBe(403);
  for (const fields of [
    { reporterId: other },
    { reason: "unknown" },
    { note: "a".repeat(501) },
    { kind: "reservation" },
    { targetId: "../list" },
  ])
    expect((await post({ ...input, ...fields })).status).toBe(400);
  expect(await reports()).toHaveLength(0);
});
it("saves once across desktop and phone even if the successful response is lost", async () => {
  const [desktop, phone] = await Promise.all([sendReport(input), post(input)]);
  expect(desktop).toBe("sent");
  expect(phone.status).toBe(204);
  expect(phone.headers.get("cache-control")).toContain("no-store");
  expect(await phone.text()).toBe("");
  expect((await post(input)).status).toBe(204);
  expect(await reports()).toMatchObject([
    { ...input, reporterId: reader, resolvedAt: null },
  ]);
  expect(
    await prisma.wishlist.findUnique({ where: { id: list } }),
  ).toMatchObject({ visibility: "PUBLIC", publication: "PUBLISHED" });
});
it("binds a public profile to the account that was shown, even if its handle is reused", async () => {
  const url =
    "https://localhost/api/v1/people?username=" + owner + "&lang=fi&page=1";
  const page = async (optIn: boolean) =>
    (
      await profile(
        new Request(url, {
          headers: {
            Authorization: "Bearer " + token,
            ...(optIn && { "X-Wishlist-Reports": "1" }),
          },
        }),
      )
    ).json();
  expect(await page(false)).not.toHaveProperty("reportRef");
  const { reportRef } = await page(true);
  const report = { ...input, kind: "profile" as const, targetId: reportRef };
  expect((await post(report)).status).toBe(204);
  expect(await reports()).toContainEqual(
    expect.objectContaining({ kind: "profile", targetId: owner }),
  );
  await prisma.user.update({
    where: { id: owner },
    data: { username: randomUUID() },
  });
  await prisma.user.update({
    where: { id: other },
    data: {
      username: owner,
      ownedLists: {
        create: {
          title: "Different account",
          memberships: { create: { userId: other, role: "ADMIN" } },
        },
      },
    },
  });
  try {
    expect(await sendReport(report)).toBe("unavailable");
  } finally {
    await prisma.wishlist.deleteMany({ where: { ownerId: other } });
  }
});
it("checks list and group invitation recipients and rejects revoked or declined invitations", async () => {
  for (const [kind, targetId] of [
    ["invitation", invitation],
    ["groupInvitation", groupInvitation],
  ] as const) {
    const report = { ...input, kind, targetId };
    expect((await post(report, otherToken)).status).toBe(404);
    expect(await sendReport(report)).toBe("sent");
    if (kind === "invitation")
      await prisma.invitation.update({
        where: { id: targetId },
        data: { revokedAt: new Date() },
      });
    else
      await prisma.reservationParticipant.update({
        where: { id: targetId },
        data: { status: "DECLINED" },
      });
    expect((await post(report)).status).toBe(404);
  }
});
it("rechecks a wish and its photo when a public item becomes hidden", async () => {
  const photo = { ...input, kind: "image" as const, targetId: image };
  const item = { ...input, kind: "wish" as const, targetId: wish };
  expect(await sendReport(item)).toBe("sent");
  expect((await post(photo)).status).toBe(204);
  await prisma.wish.update({ where: { id: wish }, data: { hidden: true } });
  expect((await post(item)).status).toBe(404);
  expect(await sendReport(photo)).toBe("unavailable");
});
it("limits new reports without denying identical retries, then rechecks list visibility", async () => {
  for (let i = 0; i < 10; i++)
    expect((await post({ ...input, note: String(i) }, otherToken)).status).toBe(
      204,
    );
  expect((await post(input, otherToken)).status).toBe(429);
  expect((await post({ ...input, note: "0" }, otherToken)).status).toBe(204);
  await prisma.wishlist.update({
    where: { id: list },
    data: { visibility: "PRIVATE" },
  });
  expect(await sendReport(input)).toBe("unavailable");
  expect((await post(input)).status).toBe(404);
});
