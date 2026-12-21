import { randomUUID } from "node:crypto";
import { afterAll, afterEach, expect, it } from "vitest";
import { GET, POST } from "@/app/api/v1/password/route";
import { GET as session } from "@/app/api/v1/session/route";
import { authenticate, changePassword } from "@/features/auth/service/accounts";
import { limitAuthRequest } from "@/features/auth/service/request-limit";
import { hashPassword } from "@/features/password/utils/hash-and-verify";
import { createSession, validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { signInResponse } from "@/mobile-api/v1/contracts";
import { generateRandomToken, hashToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

assertTestDatabase(process.env);
const users: string[] = [];
afterEach(async () => {
  await prisma.user.deleteMany({ where: { id: { in: users.splice(0) } } });
});
afterAll(() => prisma.$disconnect());
const currentPassword = "Only-for-local-tests!";
const password = "A-new-local-password!";
const fields = { currentPassword, password, confirmPassword: password };
async function account(verified = true, provider?: "apple" | "google") {
  const id = randomUUID();
  const email = `${id}@example.test`;
  await prisma.user.create({
    data: {
      id,
      username: id,
      email,
      emailVerified: verified,
      passwordHash: provider ? null : await hashPassword(currentPassword),
      ...(provider && { identities: { create: { subject: id, provider } } }),
    },
  });
  users.push(id);
  const token = generateRandomToken();
  await createSession(token, id, prisma, "MOBILE");
  return { id, email, token };
}
function request(token?: string, data?: unknown) {
  return new Request("https://localhost/api/v1/password", {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(data),
  });
}
const save = (token?: string, data: unknown = fields) =>
  POST(request(token, data));
it("requires a verified mobile session and rejects unsupported fields and mismatches", async () => {
  const pending = await account(false);
  const user = await account();
  const web = await authenticate(user.email, currentPassword);
  for (const token of [undefined, web.token]) {
    expect((await GET(request(token))).status).toBe(401);
    expect((await save(token)).status).toBe(401);
  }
  expect((await GET(request(pending.token))).status).toBe(403);
  expect((await save(pending.token)).status).toBe(403);
  for (const data of [
    { ...fields, userId: pending.id },
    { ...fields, confirmPassword: "mismatch" },
    { ...fields, password: "short", confirmPassword: "short" },
    { ...fields, currentPassword: "" },
  ]) {
    expect((await save(user.token, data)).status).toBe(400);
  }
  const rejected = await save(user.token, {
    ...fields,
    currentPassword: "wrong",
  });
  expect(rejected.status).toBe(400);
  expect(await rejected.json()).toEqual({
    error: { code: "incorrect_password" },
  });
  expect((await session(request(user.token))).status).toBe(200);
  expect((await validateSession(web.token)).user?.id).toBe(user.id);
});
it("rotates only the changing device, revokes all old sessions and invalidates outstanding reset links", async () => {
  const { token, id, email } = await account();
  const web = await authenticate(email, currentPassword);
  const second = await authenticate(email, currentPassword, "MOBILE");
  await prisma.passwordResetToken.create({
    data: {
      userId: id,
      tokenHash: hashToken(generateRandomToken()),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  expect(await (await GET(request(token))).json()).toEqual({
    action: "change",
  });
  const response = await save(token);
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.has("set-cookie")).toBe(false);
  const result = signInResponse.parse(await response.json());
  expect(result.user.id).toBe(id);
  expect(result.token !== token).toBe(true);
  expect((await session(request(result.token))).status).toBe(200);
  expect((await validateSession(result.token)).user).toBeNull();
  expect((await validateSession(web.token)).user).toBeNull();
  expect((await session(request(second.token))).status).toBe(401);
  expect((await save(token)).status).toBe(401);
  expect(await prisma.passwordResetToken.count({ where: { userId: id } })).toBe(
    0,
  );
  await expect(authenticate(email, currentPassword)).rejects.toThrow();
  const changed = await changePassword(id, password, currentPassword);
  expect((await validateSession(changed.token)).user?.id).toBe(id);
  expect((await session(request(result.token))).status).toBe(401);
});
it("rechecks the initiating mobile session under the user lock", async () => {
  const { id, token, email } = await account();
  const web = await authenticate(email, currentPassword);
  for (const mobileSessionId of [
    web.session.id,
    hashToken(generateRandomToken()),
  ]) {
    await expect(
      changePassword(id, currentPassword, password, { mobileSessionId }),
    ).rejects.toThrow("Please sign in again");
  }
  await prisma.session.update({
    where: { id: hashToken(token) },
    data: { expiresAt: new Date(0) },
  });
  await expect(
    changePassword(id, currentPassword, password, {
      mobileSessionId: hashToken(token),
    }),
  ).rejects.toThrow("Please sign in again");
  expect((await validateSession(web.token)).user?.id).toBe(id);
});
it("shares the website attempt limit and never issues two competing replacements", async () => {
  const { token, id } = await account();
  for (let i = 0; i < 5; i++) await limitAuthRequest("password-change", id, 5);
  const blocked = await save(token);
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  const other = await account();
  const results = await Promise.all([save(other.token), save(other.token)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 401]);
  expect(await prisma.session.count({ where: { userId: other.id } })).toBe(1);
});
it.each(["apple", "google"] as const)(
  "offers email setup to a verified %s identity without revealing an address",
  async (provider) => {
    const { id, token } = await account(true, provider);
    expect(await (await GET(request(token))).json()).toEqual({
      action: "setup",
    });
    await prisma.authIdentity.updateMany({
      where: { userId: id },
      data: { pendingVerification: true },
    });
    expect(await (await GET(request(token))).json()).toEqual({
      action: "none",
    });
  },
);
