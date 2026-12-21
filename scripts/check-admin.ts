import { chromium, expect } from "@playwright/test";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { generateRandomToken, hashToken } from "../src/utils/crypto";
import { readAdminLogin } from "./mobile-admin";

Object.assign(process.env, testEnvironment);
assertTestDatabase(process.env);
const admin = readAdminLogin();
const { prisma: db } = await import("../src/lib/prisma");
const { createSession } = await import("../src/lib/lucia");
const origin = "https://127.0.0.1:3018";
const id = randomUUID();
const username = "qa-" + id.slice(0, 8);
const email = username + "@example.test";
const account = "/en/account/profile";
const base = "/moderation/en";
const browser = await chromium.launch();
const context = await browser.newContext({
  ignoreHTTPSErrors: true,
  viewport: { width: 1140, height: 910 },
  reducedMotion: "reduce",
  colorScheme: "light",
});
await context.route("**/*", (route) =>
  new URL(route.request().url()).origin === origin
    ? route.continue()
    : route.abort(),
);
const page = await context.newPage();
page.setDefaultTimeout(20000);
const link = (name: string) => page.getByRole("link", { name, exact: true });
const button = (name: string) =>
  page.getByRole("button", { name, exact: true });
const fits = async () =>
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Horizontal overflow on " + new URL(page.url()).pathname,
  );
const open = async (path: string) => {
  const response = await page.goto(origin + path);
  await page.waitForLoadState("networkidle");
  return response;
};
const snapshot = async () => ({
  open: await db.contentReport.count({ where: { resolvedAt: null } }),
  blocks: await db.accountBlock.count(),
});
const initial = await snapshot();
let created = false;
try {
  await db.user.create({ data: { id, username, email, emailVerified: true } });
  created = true;
  const token = generateRandomToken();
  await createSession(token, id);
  await context.addCookies([
    {
      url: origin,
      name: "session",
      value: token,
      httpOnly: true,
      secure: true,
    },
  ]);
  await open(account);
  await expect(link("Wishlist Admin")).toHaveCount(0);
  for (const path of [base, base + "?view=users", base + "?view=stats"]) {
    const response = await page.request.get(origin + path);
    assert.equal(response.status(), 404);
  }
  await context.clearCookies();
  await open("/en/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(admin.email);
  await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await button("Sign in").click();
  await expect(page).toHaveURL(/\/lists$/, { timeout: 20000 });
  await open(account);
  await link("Wishlist Admin").click();
  await expect(
    page.getByRole("heading", { name: "Report review" }),
  ).toBeVisible();
  assert.equal(
    await page.locator("main li").count(),
    Math.min(12, initial.open),
  );
  await link("Statistics").click();
  const value = (label: string) =>
    page.locator("dl > div").filter({ hasText: label }).locator("dd");
  await expect(value("Active blocks")).toHaveText(String(initial.blocks));
  await expect(value("Open reports")).toHaveText(String(initial.open));
  await fits();
  if (process.argv.includes("--preview"))
    await page
      .locator("main")
      .screenshot({ path: ".local/mobile/admin/stats.png" });
  await link("Users").click();
  await page.locator("select[name=by]").selectOption("email");
  await page.locator("input[name=query]").fill(email);
  await button("Find account").click();
  await expect(
    page.getByRole("heading", { name: "@" + username }),
  ).toBeVisible();
  assert(
    !page.url().includes(email) &&
      !page.url().includes(encodeURIComponent(email)),
  );
  await page.locator("summary").click();
  await button("Suspend @" + username).click();
  await expect(page.locator("select[name=reason]:invalid")).toHaveCount(1);
  await page.locator("select[name=reason]").selectOption("spam");
  await page.locator("input[name=confirm]").check();
  await button("Suspend @" + username).click();
  await expect(page.getByText("Decision saved.")).toBeVisible();
  await expect(
    page.getByText("Admin action", { exact: false }).first(),
  ).toBeVisible();
  assert.equal(await db.session.count({ where: { userId: id } }), 0);
  await link("Users").click();
  await page.locator("input[name=query]").fill("@" + username);
  await button("Find account").click();
  await link("Review suspension and restore sign-in").click();
  await page.locator("input[value=release]").check();
  await page.locator("input[name=confirm]").check();
  await button("Save decision").click();
  await expect(page.getByText("Decision saved.")).toBeVisible();
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id } })).suspendedByReport,
    null,
  );
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: "dark" });
  for (const suffix of [
    "",
    "?view=stats",
    "?view=users&user=" + id,
    "?history=1",
  ]) {
    const response = await open("/moderation/fi" + suffix);
    assert.equal(response?.status(), 200);
    assert.match(response.headers()["cache-control"] ?? "", /no-store/);
    if (suffix.includes("users")) await page.locator("summary").click();
    await page.addStyleTag({ content: "html{font-size:200% !important}" });
    await fits();
  }
  assert.deepEqual(await snapshot(), initial);
  console.log(
    "Passed local admin and ordinary sign-in access checks, aggregate counts, lookup, suspension and restoration, history, Finnish dark mode at 320px and 200% text.",
  );
} finally {
  const cookie = (await context.cookies()).find((c) => c.name === "session");
  await browser.close();
  if (cookie)
    await db.session.deleteMany({
      where: { userId: admin.id, channel: "WEB", id: hashToken(cookie.value) },
    });
  if (created) {
    await db.contentReport.deleteMany({
      where: { kind: "account", targetId: id, reviewerId: admin.id },
    });
    await db.user.delete({ where: { id, email } });
  }
  await db.$disconnect();
}
