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
const person = "review-" + run.slice(0, 8);
const id = "review-" + run;
const wishId = id + "-wish";
const title = "Garden ideas";
const origin = "https://127.0.0.1:3018";
const browser = await chromium.launch();
const token = generateRandomToken();
const userId = "e2e-owner";
const session = await createSession(token, userId);
const reports = () =>
  db.contentReport.findMany({
    where: { reporterId: userId, targetId: { in: [id, person, wishId] } },
    select: { targetId: true, reason: true, note: true },
  });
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
          title,
          memberships: { create: { role: "ADMIN", userId: person } },
          wishes: {
            create: { id: wishId, authorId: person, title: "Flowers" },
          },
        },
      },
    },
  });
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  await page.context().addCookies([
    {
      url: origin,
      name: "session",
      value: token,
      httpOnly: true,
      secure: true,
    },
  ]);
  page.setDefaultTimeout(15000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const dialog = page.getByRole("dialog");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto(origin + "/en/lists/" + id);
  await page.waitForLoadState("networkidle");
  await button("More options for " + title).click();
  await button("Report list").click();
  await expect(button("Send report")).toBeDisabled();
  await dialog.getByLabel("Spam or scam").check();
  await button("Send report").click();
  await expect(dialog.getByRole("status")).toContainText("Report received", {
    timeout: 12000,
  });
  await button("Close").click();
  await expect(button("More options for " + title)).toBeFocused();
  assert.deepEqual(await reports(), [
    { targetId: id, reason: "spam", note: "" },
  ]);
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(origin + "/fi/lists/" + id + "/wishes/" + wishId);
  await page.waitForLoadState("networkidle");
  await button("Lisää valintoja kohteelle Flowers").click();
  await button("Ilmoita toiveesta").click();
  await dialog.getByLabel("Häirintä tai uhkailu").check();
  await dialog.getByRole("textbox").fill("Testi");
  await expect(button("Lähetä ilmoitus")).toBeEnabled();
  assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  assert.equal((await reports()).length, 1);
  console.log(
    "Desktop submission, focus return and narrow Finnish cancellation passed.",
  );
  if (!process.argv.includes("--web")) {
    await simulatorCheck(
      run,
      {
        async same() {
          assert.equal((await reports()).length, 1);
        },
        async restrict() {
          await button("Lisää valintoja kohteelle Flowers").click();
          await button("Ilmoita toiveesta").click();
          await dialog.getByLabel("Häirintä tai uhkailu").check();
          await dialog.getByRole("textbox").fill("Private sample note");
          await db.wishlist.update({
            where: { id, ownerId: person },
            data: { visibility: "PRIVATE" },
          });
          await button("Lähetä ilmoitus").click();
          await expect(dialog.getByRole("alert")).toBeVisible();
          await button("Sulje").click();
          await expect(button("Lisää valintoja kohteelle Flowers")).toHaveCount(
            0,
          );
        },
      },
      "reports",
    );
    assert.equal((await reports()).length, 1);
    console.log(
      "Simulator retry, profile cancellation and loss of wish access passed.",
    );
  }
} finally {
  await browser.close();
  await db.$transaction([
    db.contentReport.deleteMany({
      where: { targetId: { in: [id, person, wishId] } },
    }),
    db.session.deleteMany({ where: { id: session.id } }),
    db.wishlist.deleteMany({ where: { id, ownerId: person } }),
    db.user.deleteMany({ where: { id: person } }),
  ]);
  await db.$disconnect();
}
