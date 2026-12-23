import { chromium, expect, webkit } from "@playwright/test";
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

function simulatorTextSize() {
  const device = readFileSync(".local/mobile/step-6-2/device", "utf8").trim();
  return (...args: string[]) =>
    execFileSync("xcrun", ["simctl", "ui", device, "content_size", ...args], {
      encoding: "utf8",
    }).trim();
}

Object.assign(process.env, testEnvironment);
const db = testPrisma();
const { createSession } = await import("../src/lib/lucia");
const origin = "https://127.0.0.1:3018";
const run = randomUUID();
const member = `list${run.slice(0, 8)}`;
const owner = `host${run.slice(0, 8)}`;
const groups = process.argv.includes("--groups");
const deletion = process.argv.includes("--deletion");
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
      ...(deletion && { titleAuthorId: member, descriptionAuthorId: owner }),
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
            authorId: deletion ? member : owner,
            title: "A picnic",
            reservations: { create: { id: run, userId: member } },
          },
          {
            ...(groups ? { id: `book${run}` } : {}),
            authorId: owner,
            title: "A book",
          },
        ],
      },
    },
  });
  await createSession(token, groups ? member : owner, db);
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
  if (
    process.argv.includes("--guests") ||
    process.argv.includes("--guest-browser")
  ) {
    await db.premiumGrant.create({
      data: {
        userId: owner,
        startsAt: new Date(Date.now() - 10000),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
  }
  if (deletion) {
    await db.wishlist.create({
      data: {
        id: `personal${run}`,
        ownerId: owner,
        title: "Winter",
        visibility: "PRIVATE",
        memberships: { create: { userId: owner, role: "ADMIN" } },
      },
    });
    for (const locale of ["en", "fi"]) {
      await page.setViewportSize({
        width: locale === "en" ? 1280 : 320,
        height: 900,
      });
      await page.goto(`${origin}/${locale}/account/delete`);
      const main = page.getByRole("main");
      await expect(main).toContainText(
        locale === "en" ? "Deleted permanently" : "Poistetaan pysyvästi",
      );
      await expect(main).toContainText(`e2e-${member}`);
      const wishes = main.locator("dl > div").filter({
        hasText:
          locale === "en"
            ? "Wishes deleted across all lists"
            : "Kaikilta listoilta poistettavat toiveet",
      });
      await expect(wishes.locator("dd")).toHaveText("1");
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      );
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const size = simulatorTextSize();
    const original = size();
    assert.equal(original, "large");
    try {
      await simulatorCheck(
        run,
        {
          async kept() {
            assert.ok(await db.user.findUnique({ where: { id: owner } }));
            await review(title, "Tea");
          },
          async maximum() {
            size("accessibility-extra-extra-extra-large");
          },
          async restore() {
            size(original);
          },
          async changed() {
            await db.wishlist.update({
              where: { id: run },
              data: { title: "Spring flowers" },
            });
          },
          async deleted() {
            assert.equal(
              await db.user.findUnique({ where: { id: owner } }),
              null,
            );
            assert.equal(
              (await db.wishlist.findUniqueOrThrow({ where: { id: run } }))
                .ownerId,
              member,
            );
            assert.equal(
              await db.wishlist.findUnique({ where: { id: `personal${run}` } }),
              null,
            );
            assert.equal(
              await db.wish.count({ where: { wishlistId: run } }),
              1,
            );
            assert.equal(
              await db.reservation.count({ where: { id: run, endedAt: null } }),
              1,
            );
            await page.goto(`${origin}/en/lists/${run}/edit`);
            await expect(page).toHaveURL(/sign-in/);
            const replacement = generateRandomToken();
            await createSession(replacement, member, db);
            await context.addCookies([
              {
                url: origin,
                name: "session",
                value: replacement,
                httpOnly: true,
                secure: true,
              },
            ]);
            await review("Spring flowers", "");
          },
        },
        "deletion",
      );
    } finally {
      size(original);
    }
    console.log(
      "Passed keep, changed impact, deletion, web sign-out, transfer and personal content removal checks.",
    );
  } else if (groups) {
    await db.reservation.update({
      where: { id: run },
      data: {
        groupEnabled: true,
        participants: {
          create: {
            userId: owner,
            inviterId: member,
            expiresAt: new Date(Date.now() + 7 * 86400000),
          },
        },
      },
    });
    const booking = () =>
      db.reservation.findFirstOrThrow({
        where: { wishId: `book${run}`, endedAt: null, groupEnabled: true },
        include: { participants: true },
      });
    await simulatorCheck(
      run,
      {
        async invited() {
          const group = await booking();
          assert.equal(group.userId, owner);
          assert.equal(group.participants[0]?.userId, member);
          assert.equal(group.participants[0]?.status, "PENDING");
          await page.goto(`${origin}/en/reservations/${group.id}`);
          await page.locator('input[name="confirm"]').check();
          await page
            .getByRole("button", { name: "Accept invitation", exact: true })
            .click();
          await expect
            .poll(async () => (await booking()).participants[0]?.status, {
              timeout: 15000,
            })
            .toBe("ACCEPTED");
        },
        async transferred() {
          const group = await booking();
          assert.equal(group.userId, member);
          assert.ok(
            group.participants.some(
              (p) => p.userId === owner && p.status === "ACCEPTED",
            ),
          );
        },
        async joined() {
          const first = await booking();
          assert.ok(
            !first.participants.some(
              (p) => p.userId === owner && p.status === "ACCEPTED",
            ),
          );
          assert.equal(
            await db.reservationParticipant.count({
              where: { reservationId: run, userId: owner, status: "ACCEPTED" },
            }),
            1,
          );
        },
        async left() {
          assert.equal(
            await db.reservationParticipant.count({
              where: { reservationId: run, userId: owner, status: "ACCEPTED" },
            }),
            0,
          );
          assert.equal(
            await db.reservation.count({
              where: {
                userId: member,
                endedAt: null,
                wish: { wishlistId: run },
              },
            }),
            2,
          );
          await db.wish.create({
            data: {
              id: `solo${run}`,
              title: "A gift",
              authorId: owner,
              wishlistId: run,
              reservations: { create: { id: `solo${run}`, userId: owner } },
            },
          });
        },
        async converted() {
          const group = await db.reservation.findUniqueOrThrow({
            where: { id: `solo${run}` },
          });
          assert.ok(group.groupEnabled && !group.endedAt);
        },
        async canceled() {
          const group = await db.reservation.findUniqueOrThrow({
            where: { id: `solo${run}` },
          });
          assert.ok(group.endedAt);
          assert.equal(
            await db.reservation.count({ where: { wishId: group.wishId } }),
            1,
          );
        },
      },
      "groups",
    );
    console.log(
      "Passed iPhone group creation, browser acceptance, transfer, joining, leaving, Finnish conversion and cancellation.",
    );
  } else if (process.argv.includes("--guest-browser")) {
    // Exercise the real mobile and website origins with live reload enabled.
    const mobile = generateRandomToken();
    await createSession(mobile, owner, db, "MOBILE");
    const manage = (data: object) =>
      context.request.post(`${origin}/api/v1/lists/${run}/guest-links`, {
        headers: { authorization: `Bearer ${mobile}` },
        data: { ...data, confirmed: true },
      });
    const result = await manage({
      action: "create",
      label: "Browser",
      days: 1,
      hidden: false,
    });
    assert.equal(result.status(), 201);
    const link = await result.json();
    const safari = await webkit.launch();
    try {
      for (const engine of [browser, safari]) {
        const tab = await engine.newPage({ ignoreHTTPSErrors: true });
        let entries = 0;
        tab.on("request", (req) => {
          if (
            req.isNavigationRequest() &&
            new URL(req.url()).pathname === "/fi/guest"
          )
            entries++;
        });
        const entry = `${origin}/fi/guest`;
        const main = tab.getByRole("main");
        // Never print a guest fragment, even when navigation times out.
        try {
          await tab.goto(`${entry}#${link.token}`);
          await tab.waitForURL(`${entry}/lists/${run}`, { timeout: 15000 });
        } catch {
          throw new Error(
            `Could not exchange the mobile guest link in ${engine.browserType().name()}`,
          );
        }
        await expect(main).toContainText("A book");
        await expect(main).not.toContainText("A picnic");
        await tab.waitForLoadState("networkidle");
        assert.equal(entries, 1);
        await tab.goto(entry);
        await expect(main.getByRole("alert")).toBeVisible({ timeout: 15000 });
        await tab.waitForLoadState("networkidle");
        assert.equal(entries, 2);
        await tab.close();
        console.log(
          `Passed ${engine.browserType().name()} mobile guest link and missing fragment.`,
        );
      }
    } finally {
      await safari.close();
      assert.equal(
        (await manage({ action: "revoke", id: link.id })).status(),
        204,
      );
    }
  } else if (process.argv.includes("--guests")) {
    const listLinks = async () => {
      await page.goto(`${origin}/en/lists/${run}/guest-links`);
      await expect(page.getByRole("main")).toContainText("Family");
    };
    const size = simulatorTextSize();
    const initial = size();
    assert.equal(
      initial,
      "large",
      "Start the simulator at its default text size.",
    );
    try {
      await simulatorCheck(
        run,
        {
          async opened() {
            const link = await db.guestLink.findFirstOrThrow({
              where: { wishlistId: run, label: "Family", revokedAt: null },
            });
            assert.ok(
              Math.abs(+link.expiresAt - +link.createdAt - 7 * 86400000) <
                60000,
            );
            await listLinks();
            await db.wish.updateMany({
              where: { wishlistId: run, title: "A book" },
              data: { hidden: true },
            });
          },
          async revoked() {
            assert.equal(
              await db.guestLink.count({
                where: { wishlistId: run, revokedAt: null },
              }),
              0,
            );
            await listLinks();
            await expect(page.getByRole("main")).toContainText(
              /Revoked|Disabled/i,
            );
          },
          async maximum() {
            size("accessibility-extra-extra-extra-large");
          },
          async restore() {
            size(initial);
          },
        },
        "guests",
      );
    } finally {
      size(initial);
    }
    console.log(
      "Passed sharing card, isolated guest preview, live availability change and revocation.",
    );
  } else if (process.argv.includes("--sharing")) {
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
    const size = simulatorTextSize();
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
    if (deletion)
      await db.wishlist.deleteMany({
        where: { id: { in: [run, `personal${run}`] } },
      });
    await db.wishlist.deleteMany({ where: { id: "d" + run, ownerId: member } });
    await db.wishlist.deleteMany({
      where: { id: { in: [run, "h" + run] }, ownerId: owner },
    });
    await db.user.deleteMany({ where: { id: { in: [member, owner] } } });
  }
  await db.$disconnect();
}
