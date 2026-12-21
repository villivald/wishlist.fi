import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { accounts, testPrisma } from "../e2e/seed";
import {
  hashPassword,
  verifyPasswordHash,
} from "../src/features/password/utils/hash-and-verify";

Object.assign(process.env, testEnvironment);
assertTestDatabase(process.env);
assert.equal(process.env.MAILPIT_URL, "http://127.0.0.1:8026");
assert(!process.env.VERCEL);
const db = testPrisma();
const run = randomUUID();
const role = `pw${run.slice(0, 6)}`;
const id = randomUUID();
const email = `${role}@example.test`;
const passwordHash = await hashPassword(accounts.member.password);
const read = () =>
  db.user.findUniqueOrThrow({
    where: { id },
    select: {
      passwordHash: true,
      sessions: { select: { id: true, channel: true } },
    },
  });
const setup = process.argv.includes("--setup");
async function checkMail() {
  const base = `${testEnvironment.MAILPIT_URL}/api/v1`;
  const search = new URL(`${base}/search`);
  search.searchParams.set("query", `to:${email}`);
  const { messages } = (await (await fetch(search)).json()) as {
    messages: {
      ID: string;
      Subject: string;
      To: { Address: string }[];
    }[];
  };
  const mail = messages.find(
    (item) => item.To.length === 1 && item.To[0].Address === email,
  );
  assert(mail?.ID);
  assert.equal(
    mail.Subject,
    setup ? "Palauta Wishlist-salasanasi" : "Reset your Wishlist password",
  );
  try {
    if (setup) {
      const { Text } = (await (
        await fetch(`${base}/message/${mail.ID}`)
      ).json()) as { Text: string };
      const link = Text.match(
        /https:\/\/127\.0\.0\.1:(3018|3020)\/fi\/password-reset\/[a-z2-7]{32}/,
      )?.[0];
      assert(link, "Expected a local Finnish setup link");
      const { chromium } = await import("@playwright/test");
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage({ ignoreHTTPSErrors: true });
        await page.route("**/*", (route) =>
          new URL(route.request().url()).origin === new URL(link).origin
            ? route.continue()
            : route.abort(),
        );
        await page.goto(link);
        await page
          .getByLabel("Salasana", { exact: true })
          .fill(accounts.member.password);
        await page
          .getByLabel("Vahvista salasana", { exact: true })
          .fill(accounts.member.password);
        await page
          .getByRole("button", { name: "Palauta salasana", exact: true })
          .click();
        await page.waitForURL(/sign-in\?reset=success$/, { timeout: 10000 });
      } finally {
        await browser.close();
      }
    }
  } finally {
    const removed = await fetch(`${base}/messages`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ IDs: [mail.ID] }),
    });
    assert(removed.ok);
  }
}
const web = randomUUID();
let original: string[] = [];
try {
  await db.user.create({
    data: {
      id,
      username: `e2e-${role}`,
      email,
      emailVerified: true,
      passwordHash,
      locale: "en",
      sessions: {
        create: {
          id: web,
          channel: "WEB",
          expiresAt: new Date(Date.now() + 600000),
        },
      },
    },
  });
  if (setup) {
    await simulatorCheck(
      run,
      {
        async provider() {
          // Switch only this disposable identity to a verified provider-only account.
          await db.user.update({
            where: { id, email },
            data: {
              passwordHash: null,
              locale: "fi",
              identities: { create: { provider: "google", subject: run } },
            },
          });
        },
        async reset() {
          await checkMail();
          const account = await read();
          assert.equal(account.sessions.length, 0);
          assert(
            await verifyPasswordHash(
              account.passwordHash,
              accounts.member.password,
            ),
          );
          assert.equal(
            await db.authIdentity.count({
              where: {
                userId: id,
                provider: "google",
                subject: run,
                pendingVerification: false,
              },
            }),
            1,
          );
        },
      },
      "password-setup",
    );
    console.log(
      "Finnish setup email, browser reset, session revocation and return passed.",
    );
  } else {
    await simulatorCheck(
      run,
      {
        async unchanged() {
          const user = await read();
          assert(user.passwordHash === passwordHash);
          assert.equal(user.sessions.length, 2);
          original = user.sessions.map((s) => s.id);
          assert(original.includes(web));
        },
        async changed() {
          const user = await read();
          assert(await verifyPasswordHash(user.passwordHash, "Local-only-73!"));
          assert.equal(user.sessions.length, 1);
          assert.equal(user.sessions[0].channel, "MOBILE");
          assert(!original.includes(user.sessions[0].id));
        },
        async recovery() {
          assert.equal((await read()).sessions.length, 0);
          await checkMail();
        },
      },
      "password",
    );
    console.log(
      "Password validation, replacement, restart and recovery passed.",
    );
  }
} finally {
  try {
    await db.user.deleteMany({ where: { id, email } });
  } finally {
    await db.$disconnect();
  }
}
