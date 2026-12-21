import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { accounts, testPrisma } from "../e2e/seed";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";
import { passwordResetPath } from "../src/paths";

Object.assign(process.env, testEnvironment);
assertTestDatabase(process.env);
assert.equal(process.env.MAILPIT_URL, "http://127.0.0.1:8026");
assert(!process.env.VERCEL);
const db = testPrisma();
const run = randomUUID();
const passwordHash = await hashPassword(accounts.member.password);
function account(prefix: string) {
  const role = `${prefix}${run.slice(0, 8)}`;
  return {
    id: randomUUID(),
    username: `e2e-${role}`,
    email: `${role}@example.test`,
    passwordHash,
    emailVerified: true,
    locale: "en",
  };
}
const first = account("pref");
const second = account("next");

async function checkLanguages() {
  for (const [id, locale] of [
    [first.id, "fi"],
    [second.id, "en"],
  ]) {
    const user = await db.user.findUniqueOrThrow({
      where: { id },
      select: { locale: true },
    });
    assert.equal(user.locale, locale);
  }
}

async function checkMail() {
  const { requestPasswordRecovery } =
    await import("../src/features/auth/service/email-requests");
  const { prisma } = await import("../src/lib/prisma");
  try {
    await requestPasswordRecovery(first.email);
    const base = `${testEnvironment.MAILPIT_URL}/api/v1`;
    const search = new URL(`${base}/search`);
    search.searchParams.set("query", `to:${first.email}`);
    const { messages } = (await (await fetch(search)).json()) as {
      messages: { ID: string; Subject: string; To: { Address: string }[] }[];
    };
    const message = messages.find(
      (item) => item.To.length === 1 && item.To[0].Address === first.email,
    );
    assert(message?.ID, "Missing local test message");
    try {
      assert.equal(message.Subject, "Palauta Wishlist-salasanasi");
      const { Text } = (await (
        await fetch(`${base}/message/${message.ID}`)
      ).json()) as { Text: string };
      assert(
        Text.includes(`/fi${passwordResetPath}`),
        "Expected a Finnish reset link",
      );
    } finally {
      const removed = await fetch(`${base}/messages`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ IDs: [message.ID] }),
      });
      assert(removed.ok, "Could not remove the test message");
    }
  } finally {
    await prisma.$disconnect();
  }
}

try {
  await db.user.createMany({ data: [first, second] });
  await simulatorCheck(
    run,
    {
      async saved() {
        await checkLanguages();
        await checkMail();
      },
      switched: checkLanguages,
    },
    "preferences",
  );
  console.log(
    "Restart, language, appearance, local Finnish mail and account switching passed.",
  );
} finally {
  try {
    await db.user.deleteMany({
      where: { OR: [first, second].map(({ id, email }) => ({ id, email })) },
    });
  } finally {
    await db.$disconnect();
  }
}
