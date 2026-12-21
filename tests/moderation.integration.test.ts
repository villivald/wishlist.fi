import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as preview } from "@/app/api/moderation/[reportId]/route";
import { readGuestImage, readGuestList } from "@/features/guest/service/access";
import { readableImage } from "@/features/media/service/media";
import { mediaStorage } from "@/features/media/service/storage";
import { profileReference } from "@/features/moderation/profile-reference";
import type { ReportInput } from "@/features/moderation/report";
import {
  accountOverview,
  lookupAccount,
  moderationStats,
  suspendAccount,
} from "@/features/moderation/service/admin";
import { checkImages, imageHash } from "@/features/moderation/service/posting";
import { submitReport } from "@/features/moderation/service/reports";
import {
  decideReport,
  reviewDetail,
  reviewQueue,
} from "@/features/moderation/service/review";
import { readWishlist } from "@/features/wishlist/service/lists";
import { createSession, SuspendedAccount, validateSession } from "@/lib/lucia";
import { prisma as db } from "@/lib/prisma";
import { generateRandomToken, hashToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

assertTestDatabase(process.env);
const webAuth = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/actions/get-auth", () => ({ getAuth: webAuth }));
const owner = randomUUID(),
  reviewer = randomUUID();
let reader: string;
const list = randomUUID(),
  wish = randomUUID(),
  image = randomUUID(),
  invite = randomUUID(),
  group = randomUUID();
const targets = [owner, list, wish, image, invite, group];
const guest = generateRandomToken(),
  web = generateRandomToken(),
  mobile = generateRandomToken();
const reviewerSession = hashToken(web),
  readerSession = hashToken(mobile);
const expiresAt = new Date(Date.now() + 3600000);
const decision = (id: string, action: string, session = reviewerSession) =>
  decideReport(session, { id, decision: action, confirm: "yes" });
const detail = (id: string) => reviewDetail(reviewerSession, id);
const photo = (reportId: string) =>
  preview(new Request("https://localhost/api/moderation/" + reportId), {
    params: Promise.resolve({ reportId }),
  });
async function report(
  kind: ReportInput["kind"],
  targetId: string,
  reason: ReportInput["reason"] = "spam",
) {
  const ref = kind === "profile" ? profileReference(owner, owner) : targetId;
  expect(
    await submitReport(reader, readerSession, {
      kind,
      targetId: ref,
      reason,
      note: "Private note",
    }),
  ).toBe("sent");
  return (
    await db.contentReport.findFirstOrThrow({
      where: { reporterId: reader, kind, targetId },
    })
  ).id;
}

beforeEach(async () => {
  reader = randomUUID();
  vi.stubEnv("WISHLIST_MODERATOR_ID", reviewer);
  await db.user.createMany({
    data: [owner, reader, reviewer].map((id) => ({
      id,
      email: id + "@example.test",
      emailVerified: true,
      username: id,
      name: "Name",
    })),
  });
  await createSession(mobile, reader, db, "MOBILE");
  const session = await createSession(web, reviewer);
  webAuth.mockResolvedValue({ session });
  await db.wishlist.create({
    data: {
      id: list,
      ownerId: owner,
      title: "Reviewed list",
      memberships: { create: { userId: owner, role: "ADMIN" } },
      guestLinks: {
        create: { tokenHash: hashToken(guest), expiresAt, label: "Review" },
      },
      invitations: {
        create: {
          id: invite,
          inviterId: owner,
          email: reader + "@example.test",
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
                userId: owner,
                groupEnabled: true,
                participants: {
                  create: {
                    id: group,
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
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await db.contentReport.deleteMany({ where: { targetId: { in: targets } } });
  await db.media.deleteMany({ where: { id: image } });
  await db.wishlist.deleteMany({ where: { id: list } });
  await db.user.deleteMany({
    where: { id: { in: [owner, reader, reviewer] } },
  });
});
afterAll(() => db.$disconnect());

it("requires the configured, verified, unexpired web session for every operation", async () => {
  const id = await report("image", image);
  const admin = await createSession(generateRandomToken(), owner);
  const device = await createSession(
    generateRandomToken(),
    reviewer,
    db,
    "MOBILE",
  );
  const expired = await createSession(generateRandomToken(), reviewer);
  await db.session.update({
    where: { id: expired.id },
    data: { expiresAt: new Date(0) },
  });
  for (const session of [admin, device, expired]) {
    webAuth.mockResolvedValue({ session });
    expect(await reviewQueue(session.id, false, 1)).toBeNull();
    expect(await accountOverview(session.id, owner)).toBeNull();
    expect(
      await lookupAccount(session.id, { by: "id", query: owner }),
    ).toBeNull();
    expect(await moderationStats(session.id)).toBeNull();
    expect(
      await suspendAccount(session.id, {
        id: owner,
        username: owner,
        receipt: randomUUID(),
        reason: "spam",
        confirm: "yes",
      }),
    ).toBe("denied");
    expect(await reviewDetail(session.id, id)).toBeNull();
    expect((await photo(id)).status).toBe(404);
    expect(await decision(id, "detach", session.id)).toBe("denied");
  }
  vi.stubEnv("WISHLIST_MODERATOR_ID", "");
  expect(await detail(id)).toBeNull();
  vi.stubEnv("WISHLIST_MODERATOR_ID", reviewer);
  await db.user.update({
    where: { id: reviewer },
    data: { emailVerified: false },
  });
  expect(await decision(id, "detach")).toBe("denied");
});
it("limits exact lookup to minimal account details and keeps personal blocks aggregate", async () => {
  const find = (by: string, query: string) =>
    lookupAccount(reviewerSession, { by, query });
  expect(await find("username", `@${owner}`)).toEqual({ id: owner });
  expect(await find("id", owner)).toEqual({ id: owner });
  expect(await find("email", `${owner}@EXAMPLE.TEST`)).toEqual({ id: owner });
  expect(await find("email", "@example.test")).toEqual({ id: null });
  expect(await find("username", owner.slice(0, 8))).toEqual({ id: null });
  const overview = await accountOverview(reviewerSession, owner);
  expect(overview?.person).toEqual({
    id: owner,
    username: owner,
    createdAt: expect.any(Date),
    emailVerified: true,
    suspendedByReport: null,
  });
  const before = await moderationStats(reviewerSession);
  await db.accountBlock.create({
    data: {
      blockerId: owner,
      blockedId: reader,
      sourceHash: hashToken(randomUUID()),
    },
  });
  expect(await moderationStats(reviewerSession)).toEqual({
    ...before,
    blocks: before!.blocks + 1,
  });
  expect(await accountOverview(reviewerSession, owner)).toEqual(overview);
});
it("records independent suspensions once, guards stale or self actions, and restores sign-in only", async () => {
  const receipt = randomUUID();
  const input = {
    id: owner,
    username: owner,
    receipt,
    confirm: "yes",
    reason: "spam",
  };
  const suspend = (data: unknown) => suspendAccount(reviewerSession, data);
  expect(await suspend({ ...input, id: reviewer, username: reviewer })).toBe(
    "denied",
  );
  expect(await suspend({ ...input, confirm: "" })).toBe("invalid");
  expect(await suspend({ ...input, reason: "bogus" })).toBe("invalid");
  expect(await suspend({ ...input, username: "former-name" })).toBe("stale");
  const phone = generateRandomToken();
  await createSession(phone, owner, db, "MOBILE");
  const before = await moderationStats(reviewerSession);
  expect((await Promise.all([suspend(input), suspend(input)])).sort()).toEqual([
    "saved",
    "stale",
  ]);
  expect(await moderationStats(reviewerSession)).toEqual({
    ...before,
    suspended: before!.suspended + 1,
  });
  expect((await validateSession(phone, "MOBILE")).user).toBeNull();
  expect((await accountOverview(reviewerSession, owner))?.person).toMatchObject(
    { username: owner, suspendedByReport: receipt },
  );
  expect(await detail(receipt)).toMatchObject({
    kind: "account",
    reason: "spam",
    note: "",
    actions: ["release"],
    managedAccountId: owner,
  });
  expect(
    await db.invitation.findFirst({ where: { id: invite } }),
  ).toMatchObject({ revokedAt: expect.any(Date) });
  expect(await decision(receipt, "release")).toBe("saved");
  expect(await suspend(input)).toBe("stale");
  expect(await decision(receipt, "release")).toBe("stale");
  expect((await validateSession(phone, "MOBILE")).user).toBeNull();
  expect(await moderationStats(reviewerSession)).toEqual(before);
  expect((await detail(receipt))?.releasedAt).toBeInstanceOf(Date);
});
it("prioritizes safety, confirms once and retains a private receipt without the note", async () => {
  const older = await report("wish", wish);
  await db.contentReport.update({
    where: { id: older },
    data: { createdAt: new Date(0) },
  });
  const urgent = await report("list", list, "harassment");
  const queue = await reviewQueue(reviewerSession, false, 1);
  expect(queue?.overdue).toBeGreaterThan(0);
  expect(
    queue?.items
      .filter((row) => [older, urgent].includes(row.id))
      .map((row) => row.id),
  ).toEqual([urgent, older]);
  expect(JSON.stringify(queue)).not.toContain("Private note");
  expect(await detail(urgent)).not.toHaveProperty("reporterId");
  expect(
    await decideReport(reviewerSession, { id: urgent, decision: "archive" }),
  ).toBe("invalid");
  expect(await decision(urgent, "suspend")).toBe("stale");
  expect(
    (
      await Promise.all([
        decision(urgent, "dismiss"),
        decision(urgent, "dismiss"),
      ])
    ).sort(),
  ).toEqual(["saved", "stale"]);
  expect(
    await db.contentReport.findUnique({ where: { id: urgent } }),
  ).toMatchObject({
    reviewerId: reviewer,
    resolvedAt: expect.any(Date),
    decision: "dismiss",
    reporterId: null,
    note: "",
    targetVersion: null,
  });
  expect(await detail(urgent)).toMatchObject({ subject: null, actions: [] });
  expect(await readWishlist(list, null)).toBeTruthy();
});
it("refuses replacement content and allows dismissal of older unversioned reports", async () => {
  const id = await report("wish", wish);
  expect((await detail(id))?.subject?.title).toBe("Example");
  await db.wish.update({ where: { id: wish }, data: { title: "Replacement" } });
  expect(await detail(id)).toMatchObject({
    subject: null,
    actions: ["dismiss"],
  });
  expect(await decision(id, "deleteWish")).toBe("stale");
  expect((await photo(id)).status).toBe(404);
  await db.contentReport.update({
    where: { id },
    data: { targetVersion: null },
  });
  expect(await decision(id, "deleteWish")).toBe("stale");
  expect(await decision(id, "dismiss")).toBe("saved");
});
it("closes list, guest, media and active reservation access together", async () => {
  const id = await report("list", list);
  expect(await readGuestImage(list, image, guest)).toBeTruthy();
  expect(await readGuestList(list, guest)).toBeTruthy();
  expect(await decision(id, "archive")).toBe("saved");
  expect(await readGuestList(list, guest)).toBeNull();
  expect(await readGuestImage(list, image, guest)).toBeNull();
  expect(await readableImage(image, owner)).toBeNull();
  expect(await readWishlist(list, owner)).toBeNull();
  expect(
    await db.reservation.count({ where: { userId: owner, endedAt: null } }),
  ).toBe(0);
});
it("blocks matching original and stored photos only after a separate operator decision", async () => {
  const uploadHash = imageHash(Buffer.from(randomUUID()));
  const storedHash = imageHash(Buffer.from(randomUUID()));
  const photo = { uploadHash, storedHash, alt: "Sample" };
  try {
    await db.media.update({ where: { id: image }, data: photo });
    const id = await report("image", image);
    await checkImages(db, [photo]);
    expect((await detail(id))?.actions).toContain("blockImage");
    expect(await decision(id, "blockImage")).toBe("saved");
    expect(await readableImage(image, owner)).toBeNull();
    for (const hash of [uploadHash, storedHash]) {
      await expect(
        checkImages(db, [{ ...photo, uploadHash: hash, storedHash: null }]),
      ).rejects.toMatchObject({ code: "image_rejected" });
    }
    await checkImages(db, [
      {
        ...photo,
        uploadHash: null,
        storedHash: imageHash(Buffer.from("different")),
      },
    ]);
  } finally {
    await db.restrictedImage.deleteMany({
      where: { hash: { in: [uploadHash, storedHash] } },
    });
  }
});
it("serves a private preview only while open, then detaches the image without deleting the wish", async () => {
  const id = await report("image", image);
  vi.spyOn(mediaStorage, "get").mockResolvedValue(new Uint8Array([1]));
  const response = await photo(id);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await decision(id, "detach")).toBe("saved");
  expect((await photo(id)).status).toBe(404);
  expect(await readableImage(image, null)).toBeNull();
  expect(await readGuestImage(list, image, guest)).toBeNull();
  expect(await db.wish.count({ where: { id: wish } })).toBe(1);
});
it("removes a wish and its image access without archiving the list", async () => {
  expect(await decision(await report("wish", wish), "deleteWish")).toBe(
    "saved",
  );
  expect(await db.wish.count({ where: { id: wish } })).toBe(0);
  expect(await readableImage(image, null)).toBeNull();
  expect(await readGuestList(list, guest)).toBeTruthy();
});
it("revokes individual invitations without disclosing recipients or changing existing reservations", async () => {
  for (const [kind, target] of [
    ["invitation", invite],
    ["groupInvitation", group],
  ] as const) {
    const id = await report(kind, target);
    expect(JSON.stringify(await detail(id))).not.toContain(reader);
    expect(await decision(id, "revoke")).toBe("saved");
  }
  expect(
    await db.invitation.count({ where: { id: invite, revokedAt: null } }),
  ).toBe(0);
  expect(
    await db.reservationParticipant.count({
      where: { id: group, status: "REVOKED" },
    }),
  ).toBe(1);
  expect(
    await db.reservation.count({ where: { userId: owner, endedAt: null } }),
  ).toBe(1);
});
it("suspends both channels, revokes pending invitations and restores future sign-in only", async () => {
  const oldWeb = generateRandomToken(),
    oldPhone = generateRandomToken();
  await createSession(oldWeb, owner);
  await createSession(oldPhone, owner, db, "MOBILE");
  const id = await report("profile", owner);
  expect(await decision(id, "suspend")).toBe("saved");
  expect((await validateSession(oldWeb)).session).toBeNull();
  expect((await validateSession(oldPhone, "MOBILE")).session).toBeNull();
  for (const channel of ["WEB", "MOBILE"] as const)
    await expect(
      createSession(generateRandomToken(), owner, db, channel),
    ).rejects.toBeInstanceOf(SuspendedAccount);
  expect(await db.user.findUnique({ where: { id: owner } })).toMatchObject({
    name: null,
    username: expect.stringMatching(/^wish-/),
    suspendedByReport: id,
  });
  expect(
    await db.invitation.count({ where: { id: invite, revokedAt: null } }),
  ).toBe(0);
  expect(
    await db.reservationParticipant.count({
      where: { id: group, status: "REVOKED" },
    }),
  ).toBe(1);
  expect(
    await db.reservation.count({ where: { userId: owner, endedAt: null } }),
  ).toBe(1);
  expect(await detail(id)).toMatchObject({
    suspendedAccountId: owner,
    actions: ["release"],
  });
  expect(await decision(id, "release")).toBe("saved");
  expect(await decision(id, "release")).toBe("stale");
  expect((await detail(id))?.suspendedAccountId).toBeUndefined();
  expect((await validateSession(oldPhone, "MOBILE")).session).toBeNull();
  expect((await createSession(generateRandomToken(), owner)).userId).toBe(
    owner,
  );
  expect(await readWishlist(list, owner)).toBeTruthy();
});
it("checks access again when a review ends during image delivery", async () => {
  const id = await report("image", image);
  vi.spyOn(mediaStorage, "get").mockImplementationOnce(async () => {
    await decision(id, "dismiss");
    return new Uint8Array([1]);
  });
  expect((await photo(id)).status).toBe(404);
  expect(await readableImage(image, null)).toBeTruthy();
});
it("restricts the actual invitation sender without taking down their profile", async () => {
  const id = await report("groupInvitation", group);
  expect(await decision(id, "suspend")).toBe("saved");
  expect((await detail(id))?.suspendedAccountId).toBe(owner);
  expect(
    (await db.user.findUniqueOrThrow({ where: { id: owner } })).username,
  ).toBe(owner);
  expect(await decision(id, "release")).toBe("saved");
  expect(
    await db.reservationParticipant.count({
      where: { id: group, status: "REVOKED" },
    }),
  ).toBe(1);
});
it("can remove a profile without suspending its owner and cannot revoke a replacement invitation", async () => {
  const session = generateRandomToken();
  await createSession(session, owner);
  const id = await report("invitation", invite);
  await db.invitation.update({
    where: { id: invite },
    data: { expiresAt: new Date(expiresAt.getTime() + 60000) },
  });
  expect(await decision(id, "revoke")).toBe("stale");
  expect(await decision(await report("profile", owner), "resetProfile")).toBe(
    "saved",
  );
  expect((await validateSession(session)).user?.username).toMatch(/^wish-/);
  expect(await readWishlist(list, null)).toBeTruthy();
});
