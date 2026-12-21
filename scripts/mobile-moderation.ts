import { chromium, expect } from "@playwright/test";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { generateRandomToken } from "../src/utils/crypto";

Object.assign(process.env, testEnvironment);
assertTestDatabase(process.env);
const operator = process.env.WISHLIST_TEST_MODERATOR_ID;
assert(
  operator && /^review-[a-z0-9]{8}$/.test(operator),
  "Use a disposable local reviewer ID",
);
const { prisma: db } = await import("../src/lib/prisma");
const { createSession } = await import("../src/lib/lucia");
const owner = randomUUID(),
  reader = randomUUID(),
  list = randomUUID();
const users = [owner, reader, operator];
const origin = "https://127.0.0.1:3018";
const title = "Spring gathering";
const note = "Please check this description.";
const browser = await chromium.launch();
let created = false;
try {
  await db.user.createMany({
    data: users.map((id) => ({
      id,
      username: id,
      email: id + "@example.test",
      emailVerified: true,
    })),
  });
  created = true;
  await db.wishlist.create({
    data: {
      id: list,
      title,
      description: "Outdoor party ideas",
      ownerId: owner,
      memberships: { create: { userId: owner, role: "ADMIN" } },
    },
  });
  const token = generateRandomToken();
  await createSession(token, reader, db, "MOBILE");
  const page = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 1160, height: 940 },
  });
  page.setDefaultTimeout(18000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  const login = async (userId: string) => {
    const value = generateRandomToken();
    await createSession(value, userId);
    await page
      .context()
      .addCookies([
        { url: origin, name: "session", value, httpOnly: true, secure: true },
      ]);
  };
  const headers = { Authorization: "Bearer " + token };
  const deviceRead = async () =>
    (
      await page.request.get(origin + "/api/v1/lists/" + list, { headers })
    ).status();
  assert.equal(await deviceRead(), 200);
  const response = await page.request.post(origin + "/api/v1/reports", {
    headers,
    data: { kind: "list", targetId: list, reason: "unsafe", note },
  });
  assert(response.ok(), "Report failed " + response.status());
  const { id } = await db.contentReport.findFirstOrThrow({
    where: { reporterId: reader, targetId: list },
  });
  const queue = origin + "/moderation/en";
  const direct = queue + "?report=" + id;
  await login(owner);
  const website = await browser.newPage({ ignoreHTTPSErrors: true });
  await website.context().addCookies(await page.context().cookies());
  await website.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await website.goto(origin + "/en/lists/" + list);
  await expect(
    website.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  assert.equal((await page.goto(direct))?.status(), 404);
  await page.waitForLoadState("networkidle");
  assert(!(await page.content()).includes(note));
  await expect(page.locator("form input[name=decision]")).toHaveCount(0);
  await login(operator);
  const result = await page.goto(queue);
  assert.match(result?.headers()["cache-control"] ?? "", /no-store/);
  const row = page.locator('a[href*="report=' + id + '"]');
  await row.click();
  await expect(page.getByText(note)).toBeVisible();
  await expect(page.getByText(title)).toBeVisible();
  const fits = async () =>
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
  await fits();
  await page.getByText("Suomi", { exact: true }).click();
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(note)).toBeVisible();
  await fits();
  await page.addStyleTag({ content: "html {font-size:200% !important}" });
  await fits();
  await page.getByText("English", { exact: true }).click();
  await page.setViewportSize({ width: 1160, height: 940 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForLoadState("networkidle");
  await page.locator("input[value=archive]").check();
  const save = page.getByRole("button", { name: "Save decision" });
  await save.click();
  await expect(page.locator("input[name=confirm]:invalid")).toHaveCount(1);
  await page.locator("input[name=confirm]").check();
  await save.click();
  await expect(page.getByText("Decision saved.")).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("link", { name: "Reviewed", exact: true }).click();
  await row.click();
  await expect(page.getByText(/Archive list/)).toBeVisible();
  assert(!(await page.content()).includes(note));
  assert.equal(await deviceRead(), 404);
  await website.reload();
  await website.waitForLoadState("networkidle");
  await expect(
    website.getByRole("heading", { name: title, exact: true }),
  ).toHaveCount(0);
  assert.deepEqual(
    await db.contentReport.findUnique({
      where: { id },
      select: {
        decision: true,
        reviewerId: true,
        note: true,
        reporterId: true,
      },
    }),
    { decision: "archive", reviewerId: operator, note: "", reporterId: null },
  );
  console.log(
    "Passed mobile submission, web review, EN desktop, FI 320px dark, confirmation, history and both access checks.",
  );
} finally {
  await browser.close();
  if (created) {
    await db.contentReport.deleteMany({ where: { targetId: list } });
    await db.wishlist.deleteMany({ where: { id: list } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  await db.$disconnect();
}
