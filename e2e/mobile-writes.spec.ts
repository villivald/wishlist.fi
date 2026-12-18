import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";
import { signInResponse } from "../src/mobile-api/v1/contracts";
import { wishDetails } from "../src/mobile-api/v1/records";
import { accounts, testPrisma } from "./seed";

test("a phone creates one list and wish, reserves and releases the same wish seen on web", async ({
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
  try {
    await db.user.createMany({ data: [owner, member] });
    async function login(email: string) {
      const login = await request.post("/api/v1/sessions", {
        data: { email, password },
      });
      expect(login.status()).toBe(201);
      return {
        Authorization: `Bearer ${signInResponse.parse(await login.json()).token}`,
      };
    }
    const admin = await login(owner.email),
      guest = await login(member.email);
    async function post(path: string, data: object, auth = admin) {
      const headers = { ...auth, "Idempotency-Key": randomUUID() };
      const send = () => request.post(`/api/v1${path}`, { headers, data });
      const response = await send();
      expect(response.status()).toBe(201);
      const { id } = await response.json();
      const lookup = await request.get("/api/v1/operations/current", {
        headers,
      });
      expect(await lookup.json()).toMatchObject({ id });
      expect(await (await send()).json()).toEqual({ id });
      return id as string;
    }
    const listId = await post("/lists", {
      title: "June birthday",
      description: "",
      access: "PUBLIC",
      reservationsEnabled: true,
    });
    const path = `/lists/${listId}/wishes`;
    const id = await post(path, { title: "Green teapot" });
    const wish = `${path}/${id}`;
    await page.goto("/en/sign-in");
    await page.getByLabel("Email", { exact: true }).fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/lists$/);
    const main = page.getByRole("main");
    await expect(
      main.getByRole("link", { name: "June birthday", exact: true }),
    ).toHaveCount(1);
    await page.goto(`/en/lists/${listId}`);
    await expect(
      main.getByRole("heading", { name: "Green teapot", exact: true }),
    ).toHaveCount(1);
    const reservation = await post(wish + "/reservations", {}, guest);
    await page.goto(`/en${wish}`);
    const revoke = main.getByRole("button", {
      name: "Revoke reservation",
      exact: true,
    });
    await expect(revoke).toBeVisible();
    await expect(main).not.toContainText(member.username);
    const headers = { ...guest, "Idempotency-Key": randomUUID() };
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(
        (
          await request.delete(`/api/v1${wish}/reservations/${reservation}`, {
            headers,
          })
        ).status(),
      ).toBe(204);
    }
    await page.reload();
    await expect(main).toContainText("Green teapot");
    await expect(revoke).toHaveCount(0);
    const fresh = await request.get(`/api/v1${wish}`, { headers: guest });
    expect(wishDetails.parse(await fresh.json()).reservation.state).toBe(
      "available",
    );
  } finally {
    await db.wishlist.deleteMany({ where: { ownerId: owner.id } });
    await db.user.deleteMany({ where: { id: { in: [owner.id, member.id] } } });
    await db.$disconnect();
  }
});
