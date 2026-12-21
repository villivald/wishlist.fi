import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { accounts, testPrisma } from "../e2e/seed";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";
import { generateRandomToken } from "../src/utils/crypto";

Object.assign(process.env, testEnvironment);
const db = testPrisma();
const { createSession } = await import("../src/lib/lucia");
const origin = "https://127.0.0.1:3018";
const run = randomUUID();
const member = "exit" + run.slice(0, 8);
const owner = "host" + run.slice(0, 8);
const title = "Spring weekend";
const token = generateRandomToken();
const where = { id: run };
const membership = { userId: member, wishlistId: run };
const browser = await chromium.launch();
const passwordHash = await hashPassword(accounts.member.password);
let created = false;
try {
  await db.user.createMany({
    data: [member, owner].map((id) => ({
      id,
      username: "e2e-" + id,
      email: id + "@example.test",
      passwordHash,
      emailVerified: true,
    })),
  });
  created = true;
  await db.wishlist.create({
    data: {
      id: run,
      ownerId: owner,
      title,
      visibility: "PRIVATE",
      publication: "DRAFT",
      memberships: {
        create: [{ userId: owner, role: "ADMIN" }, { userId: member }],
      },
      wishes: { create: { id: run, authorId: owner, title: "A picnic" } },
    },
  });
  await createSession(token, member, db);
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  await context.addCookies([
    {
      url: origin,
      name: "session",
      value: token,
      httpOnly: true,
      secure: true,
    },
  ]);
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  const review = async (label?: string) => {
    await page.goto(origin + "/en/lists?shared=1");
    await page.waitForLoadState("networkidle");
    const button = page.getByRole("button", {
      name: "Leave list",
      exact: true,
    });
    await expect(button).toHaveCount(label ? 1 : 0);
    if (label)
      await expect(
        page.getByRole("heading", { name: label, exact: true }),
      ).toBeVisible();
    if (label !== title)
      await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  };
  await review("Hidden list");
  const mobile = generateRandomToken();
  await createSession(mobile, member, db, "MOBILE");
  const library = await context.request.get(origin + "/api/v1/library?page=1", {
    headers: {
      Authorization: "Bearer " + mobile,
      "X-Wishlist-Membership": "1",
    },
  });
  assert.equal(library.status(), 200);
  const own = await db.membership.findFirstOrThrow({ where: membership });
  assert.deepEqual((await library.json()).items, [
    { hidden: true, membershipId: own.id },
  ]);
  await simulatorCheck(
    run,
    {
      async publish() {
        await db.wishlist.update({ where, data: { publication: "PUBLISHED" } });
        await db.reservation.create({
          data: { id: run, wishId: run, userId: member },
        });
      },
      async canceled() {
        await review(title);
        assert.equal(
          await db.reservation.count({ where: { id: run, endedAt: null } }),
          1,
        );
      },
      async left() {
        await review();
        assert.equal(await db.membership.count({ where: membership }), 0);
        assert((await db.reservation.findUniqueOrThrow({ where })).endedAt);
        await db.wishlist.update({ where, data: { publication: "DRAFT" } });
        await db.membership.create({ data: membership });
      },
      async hidden() {
        await review();
        assert.equal(await db.membership.count({ where: membership }), 0);
      },
    },
    "leave",
  );
  console.log(
    "Passed hidden and private exits, changed access, cancellation, reservation expiry and desktop checks.",
  );
} finally {
  await browser.close();
  if (created) {
    await db.wishlist.deleteMany({ where: { id: run, ownerId: owner } });
    await db.user.deleteMany({ where: { id: { in: [member, owner] } } });
  }
  await db.$disconnect();
}
