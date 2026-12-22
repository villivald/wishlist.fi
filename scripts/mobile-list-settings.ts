import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { accounts, testPrisma } from "../e2e/seed";
import { imageStoragePaths } from "../src/features/media/variants";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";
import { generateRandomToken } from "../src/utils/crypto";

Object.assign(process.env, testEnvironment);
const db = testPrisma();
const { createSession } = await import("../src/lib/lucia");
const origin = "https://127.0.0.1:3018";
const run = randomUUID();
const member = `list${run.slice(0, 8)}`;
const owner = `host${run.slice(0, 8)}`;
const title = "Spring";
const token = generateRandomToken();
const membership = { userId: member, wishlistId: run };
const browser = await chromium.launch();
const passwordHash = await hashPassword(accounts.member.password);
let created = false;
let wishImageId: string | undefined;
try {
  await db.user.createMany({
    data: [member, owner].map((id) => ({
      id,
      username: `e2e-${id}`,
      email: `${id}@example.test`,
      passwordHash,
      emailVerified: true,
      postingRulesVersion: 1,
      postingRulesAcceptedAt: new Date(),
    })),
  });
  created = true;
  await db.wishlist.create({
    data: {
      id: run,
      ownerId: owner,
      title,
      description: "Tea",
      visibility: "PRIVATE",
      publication: "PUBLISHED",
      memberships: {
        create: [
          { userId: owner, role: "ADMIN" },
          { userId: member, role: "ADMIN" },
        ],
      },
      wishes: {
        create: [
          {
            id: run,
            authorId: owner,
            title: "A picnic",
            reservations: { create: { id: run, userId: member } },
          },
          { authorId: owner, title: "A book" },
        ],
      },
    },
  });
  await createSession(token, owner, db);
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
  const review = async (name: string, description: string) => {
    await page.goto(`${origin}/en/lists/${run}/edit`);
    const field = page.getByLabel("Title", { exact: true });
    await expect(field).toHaveValue(name);
    await expect(page.getByLabel("Description (optional)")).toHaveValue(
      description,
    );
    await expect(page.getByLabel("Allow reservations")).toBeChecked();
    return field;
  };
  if (process.argv.includes("--sharing")) {
    await db.premiumGrant.create({
      data: {
        userId: owner,
        startsAt: new Date(Date.now() - 10000),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    await db.wishlist.create({
      data: {
        id: "h" + run,
        title: "Hidden party",
        ownerId: owner,
        publication: "DRAFT",
        visibility: "PRIVATE",
        memberships: { create: { userId: owner, role: "ADMIN" } },
        invitations: {
          create: {
            id: run,
            inviterId: owner,
            email: member + "@example.test",
            role: "MEMBER",
            sentAt: new Date(),
            expiresAt: new Date(Date.now() + 3600000),
          },
        },
      },
    });
    await page.routeWebSocket(/\/_next\/hmr\b/, () => undefined);
    const email = `guest${run.slice(0, 8)}@example.test`;
    const pending = () =>
      db.invitation.count({
        where: { wishlistId: run, email, revokedAt: null },
      });
    await simulatorCheck(
      run,
      {
        async wrongAccount() {
          const device = readFileSync(
            ".local/mobile/step-6-2/device",
            "utf8",
          ).trim();
          execFileSync("xcrun", [
            "simctl",
            "openurl",
            device,
            `wishlist-dev://view/en/invitations/${run}`,
          ]);
        },
        async reviewed() {
          assert.equal(
            await db.membership.count({
              where: { userId: member, wishlistId: "h" + run },
            }),
            0,
          );
        },
        async joined() {
          assert.equal(
            await db.membership.count({
              where: { userId: member, wishlistId: "h" + run, role: "MEMBER" },
            }),
            1,
          );
        },
        async sent() {
          assert.equal(await pending(), 1);
          await page.goto(`${origin}/en/lists/${run}/sharing`);
          await expect(page.getByRole("main")).toContainText(email);
        },
        async revoked() {
          assert.equal(await pending(), 0);
          await page.reload();
          await expect(page.getByRole("main")).toContainText("Spring");
          await expect(page.getByRole("main")).not.toContainText(email);
        },
      },
      "sharing",
    );
    console.log(
      "Passed account switching, hidden acceptance, access navigation, invitation and revocation on iOS and web.",
    );
  } else if (process.argv.includes("--favorites")) {
    await db.wishlist.update({
      where: { id: run },
      data: { visibility: "PUBLIC" },
    });
    const userId = member;
    const active = () =>
      db.reservation.findFirst({
        where: { wishId: run, endedAt: null },
        select: { userId: true },
      });
    const webToken = generateRandomToken();
    await createSession(webToken, member, db);
    const second = await browser.newContext({ ignoreHTTPSErrors: true });
    await second.addCookies([
      {
        url: origin,
        name: "session",
        value: webToken,
        httpOnly: true,
        secure: true,
      },
    ]);
    await second.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
    const favorites = await second.newPage();
    // Avoid development reloads while XCTest captures its screenshots.
    for (const tab of [page, favorites])
      await tab.routeWebSocket(/\/_next\/hmr\b/, () => undefined);
    await simulatorCheck(
      run,
      {
        async saved() {
          assert.equal(
            await db.favoritePerson.count({
              where: { userId, personId: owner },
            }),
            1,
          );
          assert.equal(
            await db.favoriteList.count({ where: { userId, wishlistId: run } }),
            1,
          );
          await favorites.goto(`${origin}/en/favorites?view=wishes`);
          await expect(favorites.getByRole("main")).toContainText("A picnic");
          await expect(favorites.getByRole("main")).toContainText(
            "Reserved by you",
          );
        },
        async removed() {
          assert.equal(await db.favoriteWish.count({ where: { userId } }), 0);
          assert.deepEqual(await active(), { userId });
        },
        async released() {
          assert.equal(await active(), null);
          await page.goto(`${origin}/en/lists/${run}/wishes/${run}`);
          await page.waitForLoadState("networkidle");
          await page
            .getByRole("button", { name: "Reserve wish", exact: true })
            .click();
          await expect(
            page.getByRole("button", {
              name: "Cancel reservation",
              exact: true,
            }),
          ).toBeVisible();
          assert.deepEqual(await active(), { userId: owner });
        },
        async revoked() {
          assert.equal(await active(), null);
          // Reloading a native form submission can repeat the reservation POST.
          await page.goto(`${origin}/en/lists/${run}/wishes/${run}`);
          await expect(
            page.getByRole("button", { name: "Reserve wish", exact: true }),
          ).toBeVisible();
        },
      },
      "favorites",
    );
    console.log(
      "Passed cross-device favorites, cancellation and private admin revocation.",
    );
  } else if (process.argv.includes("--wishes")) {
    // Keep Next's development reloads from racing the explicit photo check.
    await page.routeWebSocket(/\/_next\/hmr\b/, () => undefined);
    const destination = "d" + run;
    await db.wishlist.create({
      data: {
        id: destination,
        title: "Birthday",
        ownerId: member,
        memberships: { create: { userId: member, role: "ADMIN" } },
      },
    });
    const source = () => db.wish.findUniqueOrThrow({ where: { id: run } });
    const active = () =>
      db.reservation.count({ where: { wishId: run, endedAt: null } });
    await simulatorCheck(
      run,
      {
        async edited() {
          const wish = await source();
          assert.equal(wish.title, "A picnic day");
          assert.equal(wish.authorId, owner);
          assert.equal(await active(), 1);
          await page.goto(`${origin}/en/lists/${run}/wishes/${run}`);
          await expect(
            page.getByRole("heading", { name: wish.title, exact: true }),
          ).toBeVisible();
        },
        async photo() {
          const media = await db.media.findUniqueOrThrow({
            where: { wishId: run },
          });
          wishImageId = media.id;
          assert.equal(media.alt, "A picnic day");
          if (process.env.WISHLIST_LARGE_PHOTO === "1") {
            assert.deepEqual([media.width, media.height], [1200, 1600]);
          }
          await page.reload();
          await expect(
            page
              .getByRole("img", { name: "A picnic day", exact: true })
              .first(),
          ).toBeVisible();
        },
        async removed() {
          assert.equal(await db.media.count({ where: { wishId: run } }), 0);
        },
        async fulfilled() {
          assert((await source()).fulfilledAt);
          assert.equal(await active(), 0);
        },
        async reopened() {
          assert.equal((await source()).fulfilledAt, null);
          assert.equal(await active(), 0);
        },
        async copied() {
          assert.equal(
            await db.wish.count({
              where: { wishlistId: destination, title: "A picnic day" },
            }),
            1,
          );
        },
        async moved() {
          assert.equal((await source()).wishlistId, destination);
        },
        async deleted() {
          assert.equal(await db.wish.count({ where: { id: run } }), 0);
          assert.equal(
            await db.wish.count({ where: { wishlistId: destination } }),
            1,
          );
        },
      },
      "wish-management",
    );
    console.log(
      "Passed wish editing, filtering, fulfillment, reopening, copying, moving and deletion.",
    );
  } else if (process.argv.includes("--management")) {
    await db.premiumGrant.create({
      data: {
        userId: owner,
        startsAt: new Date(),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    const device = readFileSync(".local/mobile/step-6-2/device", "utf8").trim();
    const size = (...args: string[]) =>
      execFileSync("xcrun", ["simctl", "ui", device, "content_size", ...args], {
        encoding: "utf8",
      }).trim();
    const initial = size();
    assert(initial && !["unknown", "unsupported"].includes(initial));
    const saved = () =>
      db.wishlist.findUniqueOrThrow({
        where: { id: run },
        include: { image: true, wishes: true },
      });
    const active = () =>
      db.reservation.count({
        where: { wish: { wishlistId: run }, endedAt: null },
      });
    let coverId: string | undefined;
    try {
      await simulatorCheck(
        run,
        {
          async maximum() {
            size("accessibility-extra-extra-extra-large");
          },
          async restore() {
            size(initial);
          },
          async canceled() {
            assert((await saved()).reservationsEnabled);
          },
          async paused() {
            assert.equal(await active(), 1);
            await page.goto(`${origin}/en/lists/${run}/edit`);
            await expect(
              page.getByLabel("Allow reservations"),
            ).not.toBeChecked();
          },
          async reserved() {
            assert((await saved()).reservationsEnabled);
            const book = (await saved()).wishes.find(
              (w) => w.title === "A book",
            );
            assert(book);
            await db.reservation.create({
              data: { userId: member, wishId: book.id },
            });
          },
          async hidden() {
            assert.equal(await active(), 0);
            assert.equal((await saved()).publication, "DRAFT");
          },
          async cover() {
            const list = await saved();
            coverId = list.image?.id;
            assert.equal(list.image?.alt, "Holiday");
            assert.equal(list.theme, "botanical");
            assert.equal(list.visibility, "PRIVATE");
            assert.equal(list.publication, "PUBLISHED");
            await review(title, "Tea");
            await page.goto(`${origin}/en/lists/${run}`);
            await expect(
              page.getByRole("img", { name: "Holiday", exact: true }).first(),
            ).toBeVisible();
          },
          async removed() {
            assert.equal((await saved()).image, null);
            assert.equal((await saved()).theme, "botanical");
          },
          async kept() {
            assert.equal((await saved()).title, title);
          },
          async deleted() {
            assert.equal(await db.wishlist.count({ where: { id: run } }), 0);
            const response = await page.goto(`${origin}/en/lists/${run}`);
            assert(response);
            await expect(
              page.getByRole("heading", { name: title, exact: true }),
            ).toHaveCount(0);
          },
        },
        "list-management",
      );
    } finally {
      size(initial);
      if (coverId) {
        const image = await db.media.findUnique({ where: { id: coverId } });
        if (image?.provider === "LOCAL") {
          const { mediaStorage } =
            await import("../src/features/media/service/storage");
          await db.media.delete({ where: { id: coverId } });
          for (const path of imageStoragePaths(image))
            await mediaStorage.delete("LOCAL", path);
        }
      }
    }
    console.log(
      "Passed audience review, changed reservations, large text, themes, cover and deletion.",
    );
  } else {
    await simulatorCheck(
      run,
      {
        async saved() {
          await review("Spring day", "");
        },
        async desktop() {
          const field = await review("Spring day", "");
          await page.waitForLoadState("networkidle");
          await field.fill("Autumn");
          await page
            .getByRole("button", { name: "Save changes", exact: true })
            .click();
          await expect(page.getByRole("status")).toContainText("Changes saved");
        },
        async merged() {
          await review("Autumn", "Coffee");
          const card = page.getByRole("listitem").filter({
            has: page.getByRole("heading", { name: "Autumn", exact: true }),
          });
          await page.goto(`${origin}/en/lists`);
          await expect(
            card.getByText("1 available wish", { exact: true }),
          ).toBeVisible();
          await expect(
            card.getByText("1 reserved", { exact: true }),
          ).toBeVisible();
          await page.goto(`${origin}/en/lists/${run}/wishes/${run}`);
          await page.waitForLoadState("networkidle");
          await expect(page.getByRole("main")).not.toContainText(
            `e2e-${member}`,
          );
          await page
            .getByRole("button", { name: "Revoke reservation", exact: true })
            .click();
          await expect(
            page.getByRole("button", { name: "Reserve wish", exact: true }),
          ).toBeVisible();
          await page.goto(`${origin}/en/lists`);
          await expect(
            card.getByText("2 available wishes", { exact: true }),
          ).toBeVisible();
          await expect(
            card.getByText("1 reserved", { exact: true }),
          ).toHaveCount(0);
        },
        async demote() {
          const updated = await db.membership.updateMany({
            where: membership,
            data: { role: "MEMBER" },
          });
          assert.equal(updated.count, 1);
        },
        async denied() {
          await review("Autumn", "Coffee");
        },
      },
      "list-settings",
    );
    console.log(
      "Passed list totals, draft recovery, concurrent web edits and revoked admin access.",
    );
  }
} finally {
  await browser.close();
  if (wishImageId) {
    const image = await db.media.findUnique({ where: { id: wishImageId } });
    if (image?.provider === "LOCAL") {
      const { mediaStorage } =
        await import("../src/features/media/service/storage");
      await db.media.delete({ where: { id: wishImageId } });
      for (const path of imageStoragePaths(image))
        await mediaStorage.delete("LOCAL", path);
    }
  }
  if (created) {
    await db.wishlist.deleteMany({ where: { id: "d" + run, ownerId: member } });
    await db.wishlist.deleteMany({
      where: { id: { in: [run, "h" + run] }, ownerId: owner },
    });
    await db.user.deleteMany({ where: { id: { in: [member, owner] } } });
  }
  await db.$disconnect();
}
