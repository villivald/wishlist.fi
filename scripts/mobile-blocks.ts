import { chromium, expect } from "@playwright/test";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { generateRandomToken } from "../src/utils/crypto";

Object.assign(process.env, testEnvironment);
assertTestDatabase(process.env);
const { prisma: db } = await import("../src/lib/prisma");
const { createSession } = await import("../src/lib/lucia");
const run = randomUUID();
const person = "block-" + run.slice(0, 8);
const id = "block-" + run;
const actor = "e2e-owner";
const origin = "https://127.0.0.1:3018";
const token = generateRandomToken();
const browser = await chromium.launch();
const session = await createSession(token, actor);
const pair = { blockerId: actor, blockedId: person };
const count = () => db.accountBlock.count({ where: pair });
let created = false;
try {
  await db.user.create({
    data: {
      id: person,
      email: person + "@example.test",
      emailVerified: true,
      username: person,
      ownedLists: {
        create: {
          id,
          title: "Spring ideas",
          memberships: { create: { role: "ADMIN", userId: person } },
        },
      },
    },
  });
  created = true;
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.context().addCookies([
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
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const open = async (path: string) => {
    await page.goto(origin + path);
    await page.waitForLoadState("networkidle");
  };
  const search = "/en/browse?view=users&q=" + person;
  const options = button("More options for @" + person);
  async function remove() {
    await open("/en/account/profile");
    await page.getByRole("link", { name: "Blocked accounts" }).click();
    await button("Unblock @" + person).click();
    await button("Unblock").click();
    await expect(page.getByText("Block removed.")).toBeVisible();
    await button("Close").click();
    await expect(page.getByText("You haven’t blocked anyone.")).toBeVisible();
    assert.equal(await count(), 0);
    await open(search);
    await expect(options).toBeVisible();
  }
  async function desktop() {
    assert.equal(await count(), 1);
    await open(search);
    await expect(options).toHaveCount(0);
    await remove();
    const invite = await db.invitation.create({
      data: {
        wishlistId: id,
        inviterId: person,
        email: "owner@example.test",
        role: "MEMBER",
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    await page.setViewportSize({ width: 320, height: 680 });
    await page.emulateMedia({ colorScheme: "dark" });
    await open("/fi/invitations/" + invite.id);
    await button("Lisää valintoja kohteelle @" + person).click();
    await button("Estä @" + person).click();
    await page.addStyleTag({ content: "html {font-size:200% !important}" });
    const dialog = page.locator("dialog[open]").last();
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await button("Estä käyttäjä").click();
    await expect(
      page.getByText(
        "Käyttäjä on estetty. Voit poistaa eston tiliasetuksissa.",
      ),
    ).toBeVisible();
    await button("Sulje").click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(button("Lisää valintoja kohteelle @" + person)).toHaveCount(0);
    assert.equal(await count(), 1);
    assert(
      (await db.invitation.findUniqueOrThrow({ where: { id: invite.id } }))
        .revokedAt,
    );
  }
  const sibling = await context.newPage();
  await sibling.goto(origin + search);
  const stale = sibling.getByRole("button", {
    name: "More options for @" + person,
    exact: true,
  });
  await expect(stale).toBeVisible();
  await open(search);
  await button("More options for @" + person).click();
  await button("Block @" + person).click();
  await page.keyboard.press("Escape");
  assert.equal(await count(), 0);
  await button("Block @" + person).click();
  await button("Block account").click();
  await expect(
    page.getByText("Account blocked. You can unblock it in Account."),
  ).toBeVisible();
  await button("Close").click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(options).toHaveCount(0);
  await expect(stale).toHaveCount(0);
  await sibling.close();
  await desktop();
  await remove();
  console.log(
    "Passed web profile, cancellation, Finnish invitation at 320px and 200%, account and revoked link.",
  );
  if (!process.argv.includes("--web")) {
    await simulatorCheck(
      run,
      {
        desktop,
        async removed() {
          assert.equal(await count(), 0);
        },
        async hideOpenProfile() {
          await open(search);
          await options.click();
          await button("Block @" + person).click();
          await button("Block account").click();
          await button("Close").click();
          await expect(options).toHaveCount(0);
          assert.equal(await count(), 1);
        },
      },
      "blocks",
    );
    console.log(
      "Passed iPhone block, desktop unblock and re-block, iPhone unblock and stale profile refresh.",
    );
  }
} finally {
  await browser.close();
  await db.session.deleteMany({ where: { id: session.id } });
  if (created) {
    await db.wishlist.deleteMany({ where: { id, ownerId: person } });
    await db.user.delete({ where: { id: person } });
  }
  await db.$disconnect();
}
