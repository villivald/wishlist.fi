import { randomUUID } from "node:crypto";
import { testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { accounts, testPrisma } from "../e2e/seed";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";
import { hashToken } from "../src/utils/crypto";

Object.assign(process.env, testEnvironment);
const db = testPrisma();
const run = randomUUID();
const id = `e2e-verify-${run}`;
const username = `verify${run.slice(0, 8)}`;
const email = `${username}@example.test`;
try {
  await simulatorCheck(
    run,
    {
      async create() {
        // Only this disposable local fixture has a known code. No email is sent.
        await db.user.create({
          data: {
            id,
            username,
            email,
            emailVerified: false,
            passwordHash: await hashPassword(accounts.member.password),
            emailVerificationTokens: {
              create: {
                email,
                codeHash: hashToken("ABCDEFGH"),
                expiresAt: new Date(Date.now() + 180000),
              },
            },
          },
        });
      },
    },
    "verification",
  );
  const user = await db.user.findUniqueOrThrow({
    where: { id },
    select: { emailVerified: true },
  });
  if (
    !user.emailVerified ||
    (await db.reservation.count({ where: { userId: id } }))
  )
    throw new Error("Expected verification without a reservation");
  console.log(
    "Verified email and returned to the public wish without reserving it.",
  );
} finally {
  try {
    await db.user.deleteMany({ where: { id, email } });
  } finally {
    await db.$disconnect();
  }
}
