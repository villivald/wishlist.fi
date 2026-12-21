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
const origin = "https://127.0.0.1:3018";
const where = { id: "e2e-owner" };
const select = { postingRulesVersion: true, postingRulesAcceptedAt: true };
const status = () => db.user.findUniqueOrThrow({ where, select });
const original = await status();
const empty = { postingRulesVersion: null, postingRulesAcceptedAt: null };
const token = generateRandomToken();
const mobile = generateRandomToken();
const browser = await chromium.launch();
const webSession = await createSession(token, where.id);
const device = await createSession(mobile, where.id, db, "MOBILE");
try {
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
  page.setDefaultTimeout(15000);
  const open = async (locale: string) => {
    await page.goto(origin + "/" + locale + "/lists/new");
    await page.waitForLoadState("networkidle");
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const title = page.locator('input[name="title"]');
  await db.user.update({ where, data: empty });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ colorScheme: "dark" });
  await open("fi");
  await page.addStyleTag({ content: "html {font-size:200% !important}" });
  await expect(button("Hyväksyn julkaisusäännöt")).toBeVisible();
  await expect(title).toHaveCount(0);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1120, height: 850 });
  await page.emulateMedia({ colorScheme: "light" });
  await open("en");
  assert.deepEqual(await status(), empty);
  const agree = button("I agree to the posting rules");
  await agree.focus();
  await page.keyboard.press("Enter");
  await expect(title).toBeVisible();
  const response = await context.request.get(origin + "/api/v1/posting-rules", {
    headers: { Authorization: "Bearer " + mobile },
  });
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.json(), { accepted: true, version: 1 });
  await title.fill("I will kill you");
  await button("Create list").click();
  await expect(
    page
      .getByText(
        "Check the wording and remove threats, harassment, private details or spam.",
      )
      .first(),
  ).toBeVisible();
  await expect(title).toHaveValue("I will kill you");
  console.log(
    "Passed web rules, Finnish at 320px and 200%, keyboard acceptance, mobile status and rejected web post.",
  );
  if (!process.argv.includes("--web")) {
    await db.user.update({ where, data: empty });
    await open("en");
    await expect(agree).toBeVisible();
    await simulatorCheck(
      randomUUID(),
      {
        async canceled() {
          assert.deepEqual(await status(), empty);
        },
        async accepted() {
          assert.equal((await status()).postingRulesVersion, 1);
          await open("en");
          await expect(title).toBeVisible();
          await expect(agree).toHaveCount(0);
        },
      },
      "posting",
    );
    console.log("Passed iPhone cancel and accept with desktop verification.");
  }
} finally {
  await browser.close();
  await db.user.update({ where, data: original });
  await db.session.deleteMany({
    where: { id: { in: [webSession.id, device.id] } },
  });
  await db.$disconnect();
}
