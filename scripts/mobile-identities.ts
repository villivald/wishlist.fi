import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { accounts, testPrisma } from "../e2e/seed";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";

Object.assign(process.env, testEnvironment);
assertTestDatabase(process.env);
assert(!process.env.VERCEL);
const db = testPrisma();
const run = randomUUID();
const role = `id${run.slice(0, 6)}`;
const id = randomUUID();
const email = `${role}@example.test`;
try {
  await db.user.create({
    data: {
      id,
      username: `e2e-${role}`,
      email,
      passwordHash: await hashPassword(accounts.member.password),
      emailVerified: true,
      locale: "en",
    },
  });
  await simulatorCheck(
    run,
    {
      async linked() {
        const sessions = await db.session.findMany({
          where: { userId: id },
          select: { id: true },
        });
        assert.equal(sessions.length, 1);
        const where = { sessionId: sessions[0].id };
        assert.equal(await db.googleAuthRequest.count({ where }), 0);
        assert.equal(await db.appleAuthRequest.count({ where }), 0);
        assert.equal(await db.authIdentity.count({ where: { userId: id } }), 0);
        // Only exercise the connected display. No live provider credentials.
        await db.authIdentity.createMany({
          data: ["apple", "google"].map((provider) => ({
            provider,
            subject: randomUUID(),
            userId: id,
          })),
        });
      },
    },
    "identities",
  );
  assert.equal(await db.session.count({ where: { userId: id } }), 0);
  console.log(
    "Provider selection, password rejection and connected display passed.",
  );
} finally {
  try {
    await db.user.deleteMany({ where: { id, email } });
  } finally {
    await db.$disconnect();
  }
}
