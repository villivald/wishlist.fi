import { type APIRequestContext, expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  googleStartResponse,
  signInResponse,
} from "../src/mobile-api/v1/contracts";
import { generateRandomToken, hashToken } from "../src/utils/crypto";
import { testEnvironment, testOrigin } from "./environment";
import { accounts, resetFixtures, testPrisma } from "./seed";

test("browser and iPhone sign in independently and logout revokes only the bearer session", async ({
  page,
  context,
  browser,
  request,
}) => {
  await resetFixtures();
  await page.goto("/en/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(accounts.owner.email);
  await page
    .getByLabel("Password", { exact: true })
    .fill(accounts.owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/lists$/);
  const cookie = (await context.cookies()).find(
    (value) => value.name === "session",
  );
  expect(cookie).toBeDefined();
  const path = "/api/v1/session";
  expect((await page.request.get(path)).status()).toBe(401);
  expect(
    (
      await request.get(path, {
        headers: { Authorization: `Bearer ${cookie?.value}` },
      })
    ).status(),
  ).toBe(401);
  const login = await request.post("/api/v1/sessions", {
    data: accounts.owner,
  });
  expect(login.status()).toBe(201);
  expect(login.headers()["set-cookie"]).toBeUndefined();
  const { token, ...session } = signInResponse.parse(await login.json());
  const headers = { Authorization: `Bearer ${token}` };
  const read = await request.get(path, { headers });
  expect(read.headers()["cache-control"]).toContain("no-store");
  expect(await read.json()).toEqual(session);
  const other = await browser.newContext();
  try {
    await other.addCookies([
      { name: "session", value: token, url: new URL(page.url()).origin },
    ]);
    const visitor = await other.newPage();
    await visitor.goto(page.url());
    await expect(visitor).toHaveURL(/\/sign-in/);
  } finally {
    await other.close();
  }
  expect((await request.delete(path, { headers })).status()).toBe(204);
  expect((await request.get(path, { headers })).status()).toBe(401);
  await page.reload();
  await expect(page).toHaveURL(/\/lists$/);
});

async function exchangeIdentity(
  request: APIRequestContext,
  identity: { email: string; subject: string },
  variant: "wrong-client" | "wrong-nonce" | "valid" = "valid",
) {
  const start = await request.post("/api/v1/google/start", {
    data: { intent: "sign-in", locale: "en" },
  });
  expect(start.status()).toBe(201);
  const { url, verifier, state } = googleStartResponse.parse(
    await start.json(),
  );
  const params = new URL(url).searchParams;
  expect(params.get("client_id")).toBe(
    "123456-mobile.apps.googleusercontent.com",
  );
  const code = Buffer.from(
    JSON.stringify({
      challenge: params.get("code_challenge"),
      nonce: variant === "wrong-nonce" ? "another" : params.get("nonce"),
      badAudience: variant === "wrong-client",
      ...identity,
    }),
  ).toString("base64url");
  const response = await request.post("/api/v1/google/exchange", {
    data: { state, verifier, code },
  });
  expect(response.headers()["set-cookie"]).toBeUndefined();
  return response;
}

test("iOS exchanges a signed Google identity only for the expected client and nonce", async ({
  request,
}) => {
  const db = testPrisma();
  const subject = randomUUID();
  const email = `${subject}@gmail.com`;
  try {
    for (const variant of ["wrong-client", "wrong-nonce", "valid"] as const) {
      const response = await exchangeIdentity(
        request,
        { subject, email },
        variant,
      );

      if (variant !== "valid") {
        expect(response.status()).toBe(400);
        continue;
      }
      expect(response.status()).toBe(201);
      const { token, user } = signInResponse.parse(await response.json());
      expect(user.emailVerified).toBe(true);
      const session = await request.get("/api/v1/session", {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(session.status()).toBe(200);
      expect((await session.json()).user).toEqual(user);
    }
  } finally {
    await db.user.deleteMany({
      where: { email, identities: { some: { provider: "google", subject } } },
    });
    await db.$disconnect();
  }
});

async function testEmail(email: string, subject: string) {
  const base = `${testEnvironment.MAILPIT_URL}/api/v1`;
  const search = new URL(`${base}/search`);
  search.searchParams.set("query", `to:${email}`);
  const { messages } = (await (await fetch(search)).json()) as {
    messages: { ID: string; Subject: string; To: { Address: string }[] }[];
  };
  const message = messages.find(
    (m) =>
      m.Subject === subject && m.To.length === 1 && m.To[0].Address === email,
  );
  if (!message) throw new Error("Expected test email missing");
  const { Text } = (await (
    await fetch(`${base}/message/${message.ID}`)
  ).json()) as { Text: string };
  return Text;
}

test("mobile recovery stays neutral and a browser reset revokes sessions only once", async ({
  page,
  request,
}) => {
  const prisma = testPrisma();
  const username = randomUUID();
  const email = `${username}@example.test`;
  const device = generateRandomToken();
  const { id } = await prisma.user.create({
    data: {
      username,
      email,
      emailVerified: true,
      sessions: {
        create: {
          id: hashToken(device),
          channel: "MOBILE",
          expiresAt: new Date(Date.now() + 600000),
        },
      },
    },
  });
  const status = async (token: string) =>
    (
      await request.get("/api/v1/session", {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).status();
  const reset = async (path: string, password: string) => {
    await page.goto(path);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password", { exact: true }).fill(password);
    await page
      .getByRole("button", { name: "Reset password", exact: true })
      .click();
  };
  try {
    for (const address of [`missing-${username}@example.test`, email, email]) {
      const result = await request.post("/api/v1/recovery", {
        data: { email: address, challenge: "" },
      });
      expect(result.status()).toBe(204);
      expect(await result.text()).toBe("");
    }
    const text = await testEmail(email, "Reset your Wishlist password");
    const path = text.match(/\/en\/password-reset\/[a-z2-7]{32}/)?.[0];
    if (!path || !text.includes(testOrigin + path))
      throw new Error("Missing local reset link");
    const password = "Only-local-recovery!";
    const invalid = `/en/password-reset/${generateRandomToken()}`;
    await reset(invalid, password);
    const error = page.getByRole("main").getByRole("alert");
    await expect(error).toContainText("This reset link is invalid or expired");
    expect(await status(device)).toBe(200);
    await reset(path, password);
    await expect(page).toHaveURL(/\/sign-in\?reset=success$/);
    expect(await status(device)).toBe(401);
    const login = await request.post("/api/v1/sessions", {
      data: { email, password },
    });
    expect(login.status()).toBe(201);
    const fresh = signInResponse.parse(await login.json());
    expect(fresh.user.id).toBe(id);
    await reset(path, "A-different-test-password!");
    await expect(error).toContainText("This reset link is invalid or expired");
    expect(await status(fresh.token)).toBe(200);
    expect(
      (
        await request.post("/api/v1/sessions", { data: { email, password } })
      ).status(),
    ).toBe(201);
  } finally {
    await prisma.user.deleteMany({ where: { id, email } });
    await prisma.$disconnect();
  }
});

test("external Google mailbox verification and password setup preserve identity and revoke old sessions", async ({
  request,
  page,
}) => {
  // A unique account keeps this check independent of an ongoing phone test.
  const subject = `e2e-google-${randomUUID()}`;
  const email = `${subject}@example.test`;
  const prisma = testPrisma();
  const signIn = async () => {
    const response = await exchangeIdentity(request, { subject, email });
    expect(response.status()).toBe(201);
    return signInResponse.parse(await response.json());
  };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const setup = (token?: string, data: Record<string, string> = {}) =>
    request.post("/api/v1/password-setup", {
      headers: token ? auth(token) : {},
      data,
    });
  const session = (token: string) =>
    request.get("/api/v1/session", { headers: auth(token) });
  try {
    expect((await setup()).status()).toBe(401);
    const pending = await signIn();
    expect(pending.user.emailVerified).toBe(false);
    expect((await setup(pending.token)).status()).toBe(403);
    const message = await testEmail(email, "Verify your Wishlist email");
    const code = message.match(/\b[A-Z]{8}\b/)?.[0];
    expect(code).toBeDefined();
    const verification = await request.post("/api/v1/verification", {
      headers: auth(pending.token),
      data: { code },
    });
    expect(verification.status()).toBe(201);
    const verified = signInResponse.parse(await verification.json());
    expect(verified.user).toEqual({ ...pending.user, emailVerified: true });
    expect((await session(pending.token)).status()).toBe(401);
    expect(
      (await setup(verified.token, { email: "other@example.test" })).status(),
    ).toBe(400);
    const limited = await setup(verified.token);
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
    // Expire only this fixture's verification cooldown.
    await prisma.authRateLimit.update({
      where: { key: hashToken(`account-email-cooldown:${email}`) },
      data: { expiresAt: new Date(0) },
    });
    expect((await setup(verified.token)).status()).toBe(204);
    const mail = await testEmail(email, "Reset your Wishlist password");
    const reset = mail.match(/\/en\/password-reset\/[a-z2-7]{32}/)?.[0];
    if (!reset || !mail.includes(`${testOrigin}${reset}`))
      throw new Error("Missing local setup URL");
    expect((await setup(verified.token)).status()).toBe(429);
    expect((await session(verified.token)).status()).toBe(200);
    const other = await signIn();
    expect(other.user).toEqual(verified.user);
    const password = "New-google-password!";
    await page.goto(reset);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password", { exact: true }).fill(password);
    await page
      .getByRole("button", { name: "Reset password", exact: true })
      .click();
    await expect(page).toHaveURL(/\/sign-in\?reset=success$/);
    for (const token of [verified.token, other.token])
      expect((await session(token)).status()).toBe(401);
    const login = await request.post("/api/v1/sessions", {
      data: { email, password },
    });
    expect(login.status()).toBe(201);
    const account = signInResponse.parse(await login.json());
    expect(account.user).toEqual(verified.user);
    expect((await setup(account.token)).status()).toBe(409);
    expect((await signIn()).user).toEqual(account.user);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  }
});

test("Apple account can set a password by email and use the same account on the website", async ({
  request,
  page,
  context,
}) => {
  // Start after the provider exchange. Only the disposable fixture receives this mail.
  const subject = randomUUID();
  const email = `${subject}@privaterelay.appleid.com`;
  const token = generateRandomToken();
  const prisma = testPrisma();
  const { id } = await prisma.user.create({
    data: {
      username: `wish-${subject.slice(0, 8)}`,
      email,
      emailVerified: true,
      locale: "en",
      identities: { create: { subject, provider: "apple" } },
      sessions: {
        create: {
          id: hashToken(token),
          channel: "MOBILE",
          expiresAt: new Date(Date.now() + 600000),
        },
      },
    },
  });
  const headers = { Authorization: `Bearer ${token}` };
  try {
    expect(
      (
        await request.post("/api/v1/password-setup", { headers, data: {} })
      ).status(),
    ).toBe(204);
    const mail = await testEmail(email, "Reset your Wishlist password");
    const reset = mail.match(/\/en\/password-reset\/[a-z2-7]{32}/)?.[0];
    if (!reset || !mail.includes(`${testOrigin}${reset}`))
      throw new Error("Missing local setup URL");
    const password = "Local-Apple-test-password!";
    await page.goto(reset);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password", { exact: true }).fill(password);
    await page
      .getByRole("button", { name: "Reset password", exact: true })
      .click();
    await expect(page).toHaveURL(/\/sign-in\?reset=success$/);
    expect((await request.get("/api/v1/session", { headers })).status()).toBe(
      401,
    );
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/lists$/);
    const cookie = (await context.cookies()).find(
      (value) => value.name === "session",
    );
    const account = await prisma.session.findUnique({
      where: { id: hashToken(cookie!.value), channel: "WEB" },
      select: { userId: true },
    });
    expect(account?.userId).toBe(id);
    expect(
      await prisma.authIdentity.count({
        where: { userId: id, provider: "apple", subject },
      }),
    ).toBe(1);
  } finally {
    await prisma.user.delete({ where: { id } });
    await prisma.$disconnect();
  }
});

for (const locale of ["en", "fi"] as const) {
  const fi = locale === "fi";
  test(`shared links in ${locale} reject expired reset mail and keep the original session`, async ({
    page,
    request,
  }) => {
    const prisma = testPrisma();
    const username = randomUUID();
    const email = `${username}@example.test`;
    const device = generateRandomToken();
    const { id } = await prisma.user.create({
      data: {
        username,
        email,
        emailVerified: true,
        locale,
        sessions: {
          create: {
            id: hashToken(device),
            channel: "MOBILE",
            expiresAt: new Date(Date.now() + 600000),
          },
        },
      },
    });
    try {
      const recovery = await request.post("/api/v1/recovery", {
        data: { email, challenge: "" },
      });
      expect(recovery.status()).toBe(204);
      const text = await testEmail(
        email,
        fi ? "Palauta Wishlist-salasanasi" : "Reset your Wishlist password",
      );
      const path = text.match(/\/(en|fi)\/password-reset\/[a-z2-7]{32}/)?.[0];
      if (!path?.startsWith(`/${locale}/`) || !text.includes(testOrigin + path))
        throw new Error("Missing localized reset URL");
      await prisma.passwordResetToken.update({
        where: { userId: id },
        data: { expiresAt: new Date(0) },
      });
      await page.goto(path);
      const value = "Expired-link-test-password!";
      await page
        .getByLabel(fi ? "Salasana" : "Password", { exact: true })
        .fill(value);
      await page
        .getByLabel(fi ? "Vahvista salasana" : "Confirm password", {
          exact: true,
        })
        .fill(value);
      await page
        .getByRole("button", {
          name: fi ? "Palauta salasana" : "Reset password",
          exact: true,
        })
        .click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText(
        fi
          ? "Palautuslinkki on virheellinen tai vanhentunut"
          : "This reset link is invalid or expired",
      );
      expect(
        (
          await prisma.user.findUniqueOrThrow({
            where: { id },
            select: { passwordHash: true },
          })
        ).passwordHash,
      ).toBeNull();
      const session = await request.get("/api/v1/session", {
        headers: { Authorization: `Bearer ${device}` },
      });
      expect(session.status()).toBe(200);
    } finally {
      await prisma.user.delete({ where: { id } });
      await prisma.$disconnect();
    }
  });

  test(`shared links in ${locale} recheck the account, invitation expiry and withdrawn wish access`, async ({
    page,
    context,
  }) => {
    const prisma = testPrisma();
    const owner = randomUUID();
    const viewer = randomUUID();
    const other = randomUUID();
    const listId = randomUUID();
    const wishId = randomUUID();
    const email = `${viewer}@example.test`;
    const title = `Book ${wishId}`;
    const switchAccount = async (userId: string) => {
      const token = generateRandomToken();
      await prisma.session.create({
        data: {
          id: hashToken(token),
          userId,
          channel: "WEB",
          expiresAt: new Date(Date.now() + 600000),
        },
      });
      await context.addCookies([
        { name: "session", value: token, url: testOrigin },
      ]);
    };
    try {
      await prisma.user.createMany({
        data: [owner, viewer, other].map((id) => ({
          id,
          username: id,
          email: `${id}@example.test`,
          locale,
          emailVerified: true,
        })),
      });
      await prisma.premiumGrant.create({
        data: {
          userId: owner,
          startsAt: new Date(Date.now() - 1000),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      await prisma.wishlist.create({
        data: {
          id: listId,
          title: "Private shelf",
          ownerId: owner,
          visibility: "PUBLIC",
          memberships: { create: { userId: owner, role: "ADMIN" } },
          wishes: { create: { id: wishId, authorId: owner, title } },
        },
      });
      const invitation = await prisma.invitation.create({
        data: {
          wishlistId: listId,
          inviterId: owner,
          email,
          recipientId: viewer,
          locale,
          role: "MEMBER",
          expiresAt: new Date(Date.now() + 600000),
        },
      });
      // Copy from Browse first. An ordinary link must not preserve old access.
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.goto(`/${locale}/browse?view=wishes&q=${wishId}`);
      await page
        .getByRole("button", {
          name: fi ? `Kopioi linkki: ${title}` : `Copy link to ${title}`,
          exact: true,
        })
        .click();
      await expect(
        page.getByText(fi ? "Linkki kopioitu" : "Link copied", { exact: true }),
      ).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toBe(
        `${testOrigin}/${locale}/lists/${listId}/wishes/${wishId}`,
      );
      await prisma.wishlist.update({
        where: { id: listId },
        data: { visibility: "PRIVATE" },
      });
      await switchAccount(other);
      const url = `/${locale}/invitations/${invitation.id}`;
      const main = page.getByRole("main");
      const accept = main.getByRole("button", {
        name: fi ? "Hyväksy kutsu" : "Accept invitation",
        exact: true,
      });
      const denied = async () => {
        await expect(main).toContainText(
          fi ? "Kutsu ei ole käytettävissä" : "This invitation is unavailable",
        );
        await expect(main).not.toContainText(owner);
        await expect(accept).toHaveCount(0);
      };
      await page.goto(url);
      await denied();
      await switchAccount(viewer);
      await page.reload();
      await expect(main).toContainText(owner);
      await expect(accept).toBeVisible();
      await prisma.invitation.update({
        where: { id: invitation.id },
        data: {
          createdAt: new Date(Date.now() - 86400000),
          expiresAt: new Date(Date.now() - 60000),
        },
      });
      await page.reload();
      await denied();
      expect(
        await prisma.membership.count({
          where: { userId: viewer, wishlistId: listId },
        }),
      ).toBe(0);
      const membership = await prisma.membership.create({
        data: { userId: viewer, wishlistId: listId },
      });
      await page.goto(copied);
      await expect(main).toContainText(title);
      await prisma.membership.delete({ where: { id: membership.id } });
      await page.reload();
      await expect(
        page.getByRole("heading", {
          name: fi ? "Sivua ei löytynyt" : "Page not found",
        }),
      ).toBeVisible();
      await expect(main).not.toContainText(title);
    } finally {
      await prisma.wishlist.deleteMany({
        where: { id: listId, ownerId: owner },
      });
      await prisma.user.deleteMany({
        where: { id: { in: [viewer, other, owner] } },
      });
      await prisma.$disconnect();
    }
  });
}
