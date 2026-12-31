import { expect, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";
import { signInResponse } from "../src/mobile-api/v1/contracts";
import { reservationsPage, wishDetails } from "../src/mobile-api/v1/records";
import { assertTestDatabase, testEnvironment, testOrigin } from "./environment";
import { accounts, testPrisma } from "./seed";

assertTestDatabase(process.env);
const password = accounts.owner.password;
const account = () => {
  const id = randomUUID();
  return {
    id,
    email: `${id}@example.test`,
    username: id,
    emailVerified: true,
    postingRulesVersion: 1,
    postingRulesAcceptedAt: new Date(),
  };
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function login(page: Page, email: string) {
  await page.goto("/en/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await button(page, "Sign in").click();
  await expect(page).toHaveURL(/\/lists$/);
}
async function createOnWeb(page: Page, title: string, wish: string) {
  await page.getByRole("link", { name: "Create a list", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await button(page, "Create list").click();
  await page.getByRole("link", { name: "Add a wish", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill(wish);
  await button(page, "Add wish").click();
  await expect(
    page.getByRole("heading", { name: wish, exact: true }),
  ).toBeVisible();
  return new URL(page.url()).pathname.slice(3);
}

for (const group of [false, true]) {
  for (const order of ["race", "web first", "phone first"] as const) {
    test(`one winner for a ${group ? "group" : "single"} web request vs mobile · ${order}`, async ({
      browser,
      page,
      request,
    }) => {
      test.setTimeout(60000);
      const db = testPrisma();
      const owner = account(),
        web = account(),
        mobile = account();
      const people = [owner, web, mobile];
      const locale = group ? "fi" : "en";
      const listTitle = `Picnic ${owner.id.slice(0, 8)}`,
        wishTitle = `Canvas bag ${owner.id.slice(0, 8)}`;
      const manager = await browser.newPage({ baseURL: testOrigin });
      try {
        const passwordHash = await hashPassword(password);
        await db.user.createMany({
          data: people.map((user) => ({
            ...user,
            passwordHash,
            locale: user === owner ? locale : "en",
          })),
        });
        await login(manager, owner.email);
        const wish = await createOnWeb(manager, listTitle, wishTitle);
        const wishId = wish.split("/").at(-1)!;
        const api = `/api/v1${wish}`;
        const loginReply = await request.post("/api/v1/sessions", {
          data: { email: mobile.email, password },
        });
        const { token } = signInResponse.parse(await loginReply.json());
        const headers = { Authorization: `Bearer ${token}` };
        const detail = async () =>
          wishDetails.parse(await (await request.get(api, { headers })).json());
        const mine = async () =>
          reservationsPage
            .parse(
              await (
                await request.get("/api/v1/reservations", { headers })
              ).json(),
            )
            .items.map((r) => r.wish.id);
        await login(page, web.email);
        await page.goto(`/en${wish}`);
        expect((await detail()).reservation.state).toBe("available");
        expect((await request.get(api)).status()).toBe(200);
        if (group) {
          await page
            .getByRole("main")
            .getByText("Reserve with others", { exact: true })
            .click();
          await page
            .getByRole("checkbox", { name: /Share my name and username/ })
            .check();
        }
        const key = randomUUID();
        const book = () =>
          request.post(`${api}/reservations`, {
            headers: { ...headers, "Idempotency-Key": key },
            data: {},
          });
        // Both clients have seen the same available wish. Exercise concurrent
        // requests and each stale screen deterministically.
        const submit = () =>
          button(
            page,
            group ? "Start group reservation" : "Reserve wish",
          ).click();
        const webSuccess = () =>
          group
            ? expect(page).toHaveURL(/\/reservations\/[^/]+$/)
            : expect(button(page, "Cancel reservation")).toBeVisible();
        const compete = async () => {
          if (order === "web first") {
            await submit();
            await webSuccess();
            return book();
          }
          if (order === "phone first") {
            const result = await book();
            await submit();
            return result;
          }
          const attempt = page
            .waitForRequest(
              (r) =>
                r.method() === "POST" &&
                new URL(r.url()).pathname === `/en${wish}`,
            )
            .then(book);
          const [result] = await Promise.all([attempt, submit()]);
          return result;
        };
        const response = await compete();
        expect([201, 409]).toContain(response.status());
        const phoneWon = response.status() === 201;
        if (order !== "race") expect(phoneWon).toBe(order === "phone first");
        const winner = phoneWon ? mobile : web;
        if (phoneWon) {
          await expect(page.getByRole("main").getByRole("alert")).toContainText(
            "can no longer be reserved",
          );
          await expect(page.getByRole("main")).not.toContainText(
            mobile.username,
          );
          expect(await (await book()).json()).toEqual(await response.json());
          expect((await detail()).reservation.state).toBe("mine");
        } else {
          expect(await response.json()).toEqual({
            error: { code: "unavailable" },
          });
          await webSuccess();
          expect((await request.get(api, { headers })).status()).toBe(404);
        }
        const active = await db.reservation.findMany({
          where: { wishId, endedAt: null },
        });
        expect(active).toHaveLength(1);
        expect(active[0]).toMatchObject({
          userId: winner.id,
          groupEnabled: group && !phoneWon,
        });
        expect(await mine()).toEqual(phoneWon ? [wishId] : []);
        await page.goto("/en/reservations");
        await expect(
          page.getByRole("main").getByText(wishTitle, { exact: true }).first(),
        ).toHaveCount(phoneWon ? 0 : 1);
        expect((await request.get(api)).status()).toBe(404);
        const ownerMail = await db.accountEmail.findMany({
          where: { userId: owner.id, key: { startsWith: "wish-reserved/" } },
        });
        expect(ownerMail).toHaveLength(1);
        const [mail] = ownerMail;
        expect(mail.key).toBe(`wish-reserved/${active[0].id}`);
        const link = `${testOrigin}/${locale}${wish}`;
        expect(mail.text).toContain(link);
        const observer = await request.get(link);
        expect(await observer.text()).not.toContain(wishTitle);
        await manager.goto(link);
        const main = manager.getByRole("main");
        await expect(main).toContainText(wishTitle);
        await expect(main).toContainText(group ? "Varattu" : "Reserved");
        await expect(main).not.toContainText(winner.username);
        await expect(main).not.toContainText(winner.email);
        expect(process.env.MAILPIT_URL).toBe(testEnvironment.MAILPIT_URL);
        execFileSync(process.execPath, [
          "--import",
          "tsx",
          "e2e/deliver-reservation.ts",
          mail.id,
        ]);
        const resource = `${testEnvironment.MAILPIT_URL}/api/v1/`;
        const search = await request.get(`${resource}search`, {
          params: { query: `to:${owner.email}` },
        });
        const inbox = await search.json();
        expect(inbox.messages).toHaveLength(1);
        const message = await (
          await request.get(`${resource}message/${inbox.messages[0].ID}`)
        ).json();
        expect(message.Subject).toBe(
          group ? "Toiveesi on varattu" : "Your wish was reserved",
        );
        for (const body of [message.Text, message.HTML]) {
          expect(body).toContain(listTitle);
          expect(body).toContain(wishTitle);
          expect(body).toContain(link);
          expect(body).not.toMatch(/group reservation|ryhmävarau/i);
          for (const sensitive of [
            web.username,
            mobile.username,
            active[0].id,
            "/reservations/",
            "/edit",
            "/delete",
          ])
            expect(body).not.toContain(sensitive);
        }
      } finally {
        await manager.close();
        await db.wishlist.deleteMany({ where: { ownerId: owner.id } });
        await db.user.deleteMany({
          where: { id: { in: people.map((person) => person.id) } },
        });
        await db.$disconnect();
      }
    });
  }
}

if (["1", "interrupt"].includes(process.env.WISHLIST_SIMULATOR_CHECK ?? "")) {
  test("swap owner and reserver between the iPhone simulator and website", async ({
    page,
    request,
  }) => {
    test.setTimeout(240000);
    const db = testPrisma();
    const run = randomUUID();
    const role = `cross${run.slice(0, 6)}`;
    const phone = {
      ...account(),
      email: `${role}@example.test`,
      username: `e2e-${role}`,
    };
    const web = account();
    const ids = [phone.id, web.id];
    try {
      const passwordHash = await hashPassword(password);
      await db.user.createMany({
        data: [phone, web].map((person) => ({ ...person, passwordHash })),
      });
      await login(page, web.email);
      const fromWeb = await createOnWeb(page, "Cabin weekend", "Travel bag");
      const listId = fromWeb.split("/")[2];
      const webWish = fromWeb.split("/").at(-1)!;
      // Until Browse and shared links arrive, an existing reservation is the
      // phone's ordinary way into a list owned by someone else.
      await db.wish.create({
        data: {
          title: "Starter wish",
          authorId: web.id,
          wishlistId: listId,
          reservations: { create: { userId: phone.id } },
        },
      });
      const { simulatorCheck } = await import("./mobile-simulator");
      const observer = async (path: string, available: boolean) => {
        expect((await request.get(`/api/v1${path}`)).status()).toBe(
          available ? 200 : 404,
        );
      };
      let fromPhone = "";
      await simulatorCheck(run, {
        "web-reserve": async () => {
          const item = await db.wish.findFirstOrThrow({
            where: {
              authorId: phone.id,
              title: "Yellow canoe",
              wishlist: { ownerId: phone.id, title: "Lake house" },
            },
          });
          fromPhone = `/lists/${item.wishlistId}/wishes/${item.id}`;
          await observer(fromPhone, true);
          await page.goto(`/en${fromPhone}`);
          await button(page, "Reserve wish").click();
          await expect(button(page, "Cancel reservation")).toBeVisible();
          await observer(fromPhone, false);
        },
        "web-cancel": async () => {
          await button(page, "Cancel reservation").click();
          await expect(
            page.getByRole("status", { name: "Save confirmation" }),
          ).toHaveText("Reservation canceled.");
          await observer(fromPhone, true);
          await page.goto(`/en${fromWeb}`);
          await observer(fromWeb, true);
        },
        "phone-reserved": async () => {
          await page.reload();
          await expect(button(page, "Revoke reservation")).toBeVisible();
          await expect(page.getByRole("main")).not.toContainText(
            phone.username,
          );
          await expect(page.getByRole("main")).not.toContainText(phone.email);
          await observer(fromWeb, false);
          const active = await db.reservation.findMany({
            where: { wishId: webWish, endedAt: null },
          });
          expect(active).toHaveLength(1);
          expect(active[0].userId).toBe(phone.id);
        },
        "phone-canceled": async () => {
          await page.reload();
          await expect(
            page.getByRole("heading", { name: "Travel bag", exact: true }),
          ).toBeVisible();
          await expect(button(page, "Revoke reservation")).toHaveCount(0);
          await observer(fromWeb, true);
          expect(
            await db.reservation.count({
              where: { wishId: webWish, endedAt: null },
            }),
          ).toBe(0);
        },
      });
    } finally {
      await db.wishlist.deleteMany({ where: { ownerId: { in: ids } } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
      await db.$disconnect();
    }
  });
}

const rehearsal = process.env.WISHLIST_SIMULATOR_CHECK;
if (rehearsal === "owner-create" || rehearsal === "owner-daily") {
  const daily = rehearsal === "owner-daily";
  test("create a list and wish in Owner Rehearsal and edit on the web", async ({
    page,
    request,
  }) => {
    test.setTimeout(daily ? 330000 : 240000);
    const db = testPrisma();
    const run = randomUUID();
    const role = `pilot${run.slice(0, 6)}`;
    const email = `${role}@example.test`;
    const id = randomUUID();
    try {
      await db.user.create({
        data: {
          id,
          username: `e2e-${role}`,
          email,
          emailVerified: true,
          locale: "en",
          passwordHash: await hashPassword(password),
          postingRulesVersion: 1,
          postingRulesAcceptedAt: new Date(),
          premiumGrants: {
            create: {
              startsAt: new Date(Date.now() - 1000),
              expiresAt: new Date(Date.now() + 3600000),
            },
          },
        },
      });
      await login(page, email);
      const { simulatorCheck } = await import("./mobile-simulator");
      await simulatorCheck(
        run,
        {
          "web-edit": async () => {
            const list = await db.wishlist.findFirstOrThrow({
              where: { ownerId: id },
              include: { wishes: true, memberships: true },
            });
            expect(list).toMatchObject({
              title: "Reading nook",
              publication: "PUBLISHED",
              visibility: daily ? "PUBLIC" : "PRIVATE",
              reservationsEnabled: daily,
              memberships: [{ userId: id, role: "ADMIN" }],
              wishes: [{ title: "Desk lamp", authorId: id }],
            });
            const path = `/en/lists/${list.id}/wishes/${list.wishes[0].id}`;
            // The local test API permits signed-out public reads. The
            // production-mode owner restriction is tested separately.
            expect(
              (await request.get(`/api/v1/lists/${list.id}`)).status(),
            ).toBe(daily ? 200 : 404);
            await page.goto(path);
            await expect(
              page.getByRole("heading", { name: "Desk lamp", exact: true }),
            ).toBeVisible();
            await page
              .getByRole("link", { name: "Edit wish", exact: true })
              .click();
            await page
              .getByLabel("Title", { exact: true })
              .fill("Green desk lamp");
            await button(page, "Save changes").click();
            await expect(
              page.getByRole("heading", {
                name: "Green desk lamp",
                exact: true,
              }),
            ).toBeVisible();
            if (daily) {
              await db.wish.update({
                where: { id: list.wishes[0].id },
                data: { priceMinor: 4500, currency: "EUR", priority: 3 },
              });
              await db.wish.create({
                data: {
                  title: "Linen reading cushion with a removable cover",
                  authorId: id,
                  wishlistId: list.id,
                  createdAt: new Date(
                    list.wishes[0].createdAt.getTime() - 1000,
                  ),
                  hidden: true,
                  priority: 5,
                  priceMinor: 12999,
                  currency: "EUR",
                },
              });
            }
          },
        },
        rehearsal,
      );
      const sharing = daily && process.env.WISHLIST_CHECK_SHARING === "1";
      if (sharing) {
        expect(
          await db.wish.findMany({
            where: { authorId: id, title: "Blue cup" },
            select: {
              externalUrl: true,
              wishlist: { select: { title: true } },
            },
          }),
        ).toEqual([
          {
            externalUrl: "https://www.shop.invalid/blue-cup?size=m",
            wishlist: { title: "Reading nook" },
          },
        ]);
      }
      expect(await db.mobileOperation.count({ where: { userId: id } })).toBe(
        sharing ? 5 : daily ? 4 : 2,
      );
    } finally {
      await db.wishlist.deleteMany({ where: { ownerId: id } });
      await db.user.deleteMany({ where: { id } });
      await db.$disconnect();
    }
  });
}
