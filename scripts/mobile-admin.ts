import { randomBytes, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { z } from "zod";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { testPrisma } from "../e2e/seed";
import {
  hashPassword,
  verifyPasswordHash,
} from "../src/features/password/utils/hash-and-verify";

const directory = ".local/mobile/admin";
const path = `${directory}/login.json`;
const login = z.strictObject({
  email: z.literal("admin@example.test"),
  password: z.string().min(24).max(128),
  id: z.string().regex(/^e2e-admin-[a-f0-9-]{36}$/),
});

export function readAdminLogin() {
  const stat = lstatSync(path);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0)
    throw new Error("Use a private local admin login file.");
  return login.parse(JSON.parse(readFileSync(path, "utf8")));
}

// Never promote an existing fixture, match by email alone, or inherit a development database.
export async function prepareLocalAdmin() {
  Object.assign(process.env, testEnvironment);
  assertTestDatabase(process.env);
  const db = testPrisma();
  try {
    if (!existsSync(path)) {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const credentials = {
        email: "admin@example.test",
        password: randomBytes(24).toString("base64url"),
        id: `e2e-admin-${randomUUID()}`,
      };
      writeFileSync(path, JSON.stringify(credentials, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
    }
    const { id, email, password } = readAdminLogin();
    const existing = await db.user.findUnique({
      where: { id },
      select: {
        email: true,
        emailVerified: true,
        passwordHash: true,
        suspendedByReport: true,
      },
    });
    if (!existing) {
      await db.user.create({
        data: {
          id,
          email,
          username: "e2e-admin",
          emailVerified: true,
          passwordHash: await hashPassword(password),
        },
        select: { id: true },
      });
    } else if (
      existing.email !== email ||
      !existing.emailVerified ||
      existing.suspendedByReport ||
      !(await verifyPasswordHash(existing.passwordHash, password))
    ) {
      throw new Error(
        "The saved test administrator no longer matches this account.",
      );
    }
    console.log(
      `Local admin enabled for wishlist_test. Sign in at https://127.0.0.1:3018/en/sign-in with ${path}.`,
    );
    return id;
  } finally {
    await db.$disconnect();
  }
}
