import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";
import { signInResponse } from "../src/mobile-api/v1/contracts";
import {
  listsPage,
  reservationsPage,
  wishDetails,
  wishesPage,
} from "../src/mobile-api/v1/records";
import { accounts, testPrisma } from "./seed";

test("the web and mobile API show the same wish with viewer-specific reservation access", async ({
  page,
  request,
}) => {
  const db = testPrisma();
  const password = accounts.owner.password;
  const passwordHash = await hashPassword(password);
  const person = () => {
    const id = randomUUID();
    return {
      id,
      email: `${id}@example.test`,
      username: id,
      emailVerified: true,
      passwordHash,
    };
  };
  const owner = person(),
    member = person();
  const listId = randomUUID(),
    wishId = randomUUID();
  const listPath = `/lists/${listId}`,
    wishPath = `${listPath}/wishes/${wishId}`;
  try {
    await db.user.createMany({ data: [owner, member] });
    await db.wishlist.create({
      data: {
        id: listId,
        ownerId: owner.id,
        title: "Winter ideas",
        memberships: { create: { userId: owner.id, role: "ADMIN" } },
        wishes: {
          create: {
            id: wishId,
            authorId: owner.id,
            title: "Blue scarf",
            reservations: { create: { userId: member.id } },
          },
        },
      },
    });
    for (const user of [owner, member]) {
      const login = await request.post("/api/v1/sessions", {
        data: { email: user.email, password },
      });
      expect(login.status()).toBe(201);
      const { token } = signInResponse.parse(await login.json());
      const headers = { Authorization: `Bearer ${token}` };
      const read = async (path: string) => {
        const response = await request.get(`/api/v1${path}`, { headers });
        expect(response.status()).toBe(200);
        expect(response.headers()["cache-control"]).toContain("no-store");
        return response.json();
      };
      const personal = listsPage.parse(await read("/lists?page=1"));
      const active = reservationsPage.parse(await read("/reservations?page=1"));
      expect(personal.items.map((list) => list.id)).toEqual(
        user === owner ? [listId] : [],
      );
      expect(active.items.map((r) => r.wish.id)).toEqual(
        user === member ? [wishId] : [],
      );
      const detail = wishDetails.parse(await read(wishPath));
      expect(detail.reservation.state).toBe(
        user === owner ? "reserved" : "mine",
      );
      expect(
        wishesPage.parse(await read(`${listPath}/wishes?page=1`)).items[0]
          .reservation,
      ).toEqual(detail.reservation);

      await page.context().clearCookies();
      await page.goto("/en/sign-in");
      await page.getByLabel("Email", { exact: true }).fill(user.email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(/\/lists$/);
      await page.goto(user === owner ? `/en${listPath}` : "/en/reservations");
      await expect(page.getByRole("main")).toContainText(detail.title);
      await page.goto(`/en${wishPath}`);
      const main = page.getByRole("main");
      await expect(main).toContainText(detail.title);
      await expect(
        main.getByRole("button", {
          name: user === owner ? "Revoke reservation" : "Cancel reservation",
          exact: true,
        }),
      ).toBeVisible();
      if (user === owner) await expect(main).not.toContainText(member.username);
      // A web cookie alone does not grant mobile access to a reserved wish.
      expect((await page.request.get(`/api/v1${wishPath}`)).status()).toBe(404);
    }
  } finally {
    await db.wishlist.deleteMany({ where: { id: listId } });
    await db.user.deleteMany({ where: { id: { in: [owner.id, member.id] } } });
    await db.$disconnect();
  }
});
