import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as challengePage } from "@/app/api/v1/challenge/route";
import { POST as recover } from "@/app/api/v1/recovery/route";
import { POST as register } from "@/app/api/v1/registration/route";
import { DELETE, GET } from "@/app/api/v1/session/route";
import { POST } from "@/app/api/v1/sessions/route";
import { POST as resend } from "@/app/api/v1/verification/resend/route";
import { POST as verify } from "@/app/api/v1/verification/route";
import {
  deleteAccount,
  readDeletionImpact,
} from "@/features/account/service/account";
import {
  authenticate,
  resetPassword,
  verifyEmail,
} from "@/features/auth/service/accounts";
import { limitAuthRequest } from "@/features/auth/service/request-limit";
import { generatePasswordResetLink } from "@/features/password/utils/generate-password-reset-link";
import { SESSION_LIFETIME_MS, validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { signInResponse } from "@/mobile-api/v1/contracts";
import { hashToken } from "@/utils/crypto";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { accounts, newAccount, resetFixtures } from "../e2e/seed";

assertTestDatabase(process.env);
beforeEach(resetFixtures);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await resetFixtures();
  await prisma.$disconnect();
});
const url = "https://localhost/api/v1/session";
const owner = accounts.owner;
const request = (token?: string, method = "GET", body?: unknown) =>
  new Request(url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Content-Type": "application/json",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const post = (body: unknown, token?: string) => request(token, "POST", body);
async function issue(response: Response) {
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.has("set-cookie")).toBe(false);
  return signInResponse.parse(await response.json());
}
const login = async () => issue(await POST(post(owner)));
it("separates cookies, mobile credentials and independent logins", async () => {
  const web = await authenticate(owner.email, owner.password);
  const start = Date.now();
  const { token, ...session } = await login();
  const second = await login();
  expect(Date.parse(session.expiresAt)).toBeGreaterThanOrEqual(
    start + SESSION_LIFETIME_MS,
  );
  expect(
    await prisma.session.findUnique({ where: { id: hashToken(token) } }),
  ).toMatchObject({ channel: "MOBILE" });
  expect((await validateSession(token)).user).toBeNull();
  const cookie = new Request(url, {
    headers: { cookie: `session=${web.token}` },
  });
  for (const invalid of [
    cookie,
    request(web.token),
    request(),
    request(`${token}, Bearer ${token}`),
  ]) {
    expect((await GET(invalid)).status).toBe(401);
  }
  expect((await DELETE(request(web.token, "DELETE"))).status).toBe(401);
  expect(await (await GET(request(token))).json()).toEqual(session);
  expect((await DELETE(request(token, "DELETE", "{}"))).status).toBe(400);
  expect((await DELETE(request(token, "DELETE", ""))).status).toBe(204);
  expect((await GET(request(token))).status).toBe(401);
  expect((await GET(request(second.token))).status).toBe(200);
  expect((await validateSession(web.token)).user?.id).toBe("e2e-owner");
});
it("bounds and validates JSON before authenticating", async () => {
  const invalid = [
    post("{"),
    post({ ...owner, role: "admin" }),
    post(`{"email":"other",${JSON.stringify(owner).slice(1)}`),
    new Request(`${url}?a=1&a=2`, { method: "POST" }),
  ];
  for (const req of invalid) expect((await POST(req)).status).toBe(400);
  expect((await POST(post("x".repeat(8193)))).status).toBe(413);
  expect(
    (await POST(new Request(url, { method: "POST", body: "{}" }))).status,
  ).toBe(415);
  expect((await POST(post(owner, "invalid"))).status).toBe(401);
});
it("shares web throttling and generic failures", async () => {
  for (const input of [
    { ...owner, email: "unknown@example.test" },
    { ...owner, password: "wrong" },
  ]) {
    const response = await POST(post(input));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "invalid_credentials" },
    });
  }
  for (let i = 0; i < 9; i++) await limitAuthRequest("sign-in", owner.email);
  const response = await POST(post(owner));
  expect(response.status).toBe(429);
  expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
});
it("expires and revokes across password reset and account deletion", async () => {
  const { token, user } = await login();
  await prisma.session.update({
    where: { id: hashToken(token) },
    data: { expiresAt: new Date(0) },
  });
  expect((await GET(request(token))).status).toBe(401);
  const other = await login();
  const link = await generatePasswordResetLink(user.id);
  await resetPassword(link.split("/").at(-1)!, owner.password);
  expect((await GET(request(other.token))).status).toBe(401);
  const mobile = await login();
  const web = await authenticate(owner.email, owner.password);
  await deleteAccount(user.id, web.session.id, {
    confirmation: "DELETE",
    password: owner.password,
    impactToken: (await readDeletionImpact(user.id)).impactToken,
  });
  expect((await GET(request(mobile.token))).status).toBe(401);
});
const signup = {
  ...newAccount,
  confirmPassword: newAccount.password,
  locale: "fi",
  challenge: "",
};
it("verifies with captured mail, rotates the MOBILE session and queues one welcome", async () => {
  const { token, user } = await issue(await register(post(signup)));
  expect(user).toMatchObject({ locale: "fi", emailVerified: false });
  expect((await register(post(signup))).status).toBe(409);
  await prisma.authRateLimit.update({
    where: { key: hashToken(`account-email-cooldown:${signup.email}`) },
    data: { expiresAt: new Date(Date.now() + 25000) },
  });
  const limited = await resend(post({ challenge: "" }, token));
  expect(limited.status).toBe(429);
  const wait = Number(limited.headers.get("retry-after"));
  expect(wait).toBeGreaterThan(0);
  expect(wait).toBeLessThanOrEqual(25);
  const mail = await (
    await fetch(`${testEnvironment.MAILPIT_URL}/api/v1/message/latest`)
  ).json();
  const code = mail.Text.match(/^\s*([A-Z]{8})\s*$/m)?.[1];
  expect(code).toBeTruthy();
  await expect(
    verifyEmail(user.id, newAccount.email, code, hashToken(token)),
  ).rejects.toThrow("sign in again");
  const verified = await issue(await verify(post({ code }, token)));
  expect(verified.user.emailVerified).toBe(true);
  expect((await validateSession(verified.token)).user).toBeNull();
  expect((await GET(request(verified.token))).status).toBe(200);
  expect((await verify(post({ code }, token))).status).toBe(401);
  expect(await prisma.accountEmail.count({ where: { userId: user.id } })).toBe(
    1,
  );
});
it("rejects expired and superseded codes, then allows verification after resend", async () => {
  const { token, user } = await issue(await register(post(signup)));
  const latest = async () => {
    const mail = await (
      await fetch(`${testEnvironment.MAILPIT_URL}/api/v1/message/latest`)
    ).json();
    return mail.Text.match(/^\s*([A-Z]{8})\s*$/m)?.[1];
  };
  const old = await latest();
  await prisma.emailVerificationToken.update({
    where: { userId: user.id },
    data: { expiresAt: new Date(0) },
  });
  expect((await verify(post({ code: old }, token))).status).toBe(400);
  await prisma.authRateLimit.update({
    where: { key: hashToken(`account-email-cooldown:${signup.email}`) },
    data: { expiresAt: new Date(0) },
  });
  expect((await resend(post({ challenge: "" }, token))).status).toBe(204);
  const current = await latest();
  expect(current).not.toEqual(old);
  expect((await verify(post({ code: old }, token))).status).toBe(400);
  expect(
    (await issue(await verify(post({ code: current }, token)))).user
      .emailVerified,
  ).toBe(true);
});
it("keeps recovery neutral and sends only eligible local mail", async () => {
  for (const email of [owner.email, "missing@example.test", owner.email])
    expect((await recover(post({ email, challenge: "" }))).status).toBe(204);
  expect(
    await prisma.passwordResetToken.count({ where: { userId: "e2e-owner" } }),
  ).toBe(1);
});
it("requires a fresh challenge for the correct action when configured", async () => {
  vi.stubEnv("TURNSTILE_SECRET_KEY", "fixture-secret");
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "fixture-site");
  const page = challengePage(new Request(`${url}?action=sign_up&lang=en`));
  expect(await page.text()).toContain('data-action="sign_up"');
  expect((await register(post(signup))).status).toBe(403);
  const check = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        hostname: "127.0.0.1",
        action: "sign_up",
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        hostname: "127.0.0.1",
        action: "password_recovery",
      }),
    )
    .mockResolvedValueOnce(Response.json({ success: false }));
  vi.stubGlobal("fetch", check);
  for (const status of [403, 204, 403]) {
    expect(
      (
        await recover(
          post({ email: "missing@example.test", challenge: "test" }),
        )
      ).status,
    ).toBe(status);
  }
});
