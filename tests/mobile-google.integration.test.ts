import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as exchange } from "@/app/api/v1/google/exchange/route";
import { GET as options } from "@/app/api/v1/google/route";
import { POST as start } from "@/app/api/v1/google/start/route";
import { authenticate, verifyEmail } from "@/features/auth/service/accounts";
import {
  consumeGoogleRequest,
  createGoogleRequest,
  GoogleAuthError,
  googleChallenge,
} from "@/features/auth/service/google";
import { generateEmailVerificationCode } from "@/features/auth/utils/generate-email-verification-code";
import { validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { googleStartResponse, signInResponse } from "@/mobile-api/v1/contracts";
import { hashToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
import { accounts, resetFixtures } from "../e2e/seed";

const { provider } = vi.hoisted(() => ({ provider: vi.fn() }));
vi.mock("@/features/auth/service/google", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/service/google")>()),
  exchangeGoogleCode: provider,
}));
assertTestDatabase(process.env);
const clientId = "123456-mobile.apps.googleusercontent.com";
const identity = {
  subject: "e2e-google-ios",
  email: "e2e-google-ios@gmail.com",
  emailVerified: true,
};
const signin = { intent: "sign-in", locale: "en" };
const connect = {
  intent: "connect",
  locale: "fi",
  password: accounts.owner.password,
};
const login = () =>
  authenticate(accounts.owner.email, accounts.owner.password, "MOBILE");
const request = (body?: unknown, token?: string) =>
  new Request("https://localhost/api/v1/google", {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
async function begin(input = signin, token?: string) {
  const response = await start(request(input, token));
  expect(response.status).toBe(201);
  expect(response.headers.has("set-cookie")).toBe(false);
  const { state, url, verifier } = googleStartResponse.parse(
    await response.json(),
  );
  const params = new URL(url).searchParams;
  expect(params.get("redirect_uri")).toBe(
    "com.googleusercontent.apps.123456-mobile:/oauthredirect",
  );
  expect(params.get("code_challenge")).toBe(googleChallenge(verifier));
  expect(url).not.toContain(verifier);
  return { state, verifier, code: "one-time-code" };
}
async function finish(input: unknown, token?: string) {
  const response = await exchange(request(input, token));
  expect(response.status).toBe(201);
  expect(response.headers.has("set-cookie")).toBe(false);
  return signInResponse.parse(await response.json());
}
beforeEach(async () => {
  await resetFixtures();
  await prisma.googleAuthRequest.deleteMany();
  vi.stubEnv("GOOGLE_IOS_CLIENT_ID", clientId);
  provider.mockResolvedValue(identity);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await resetFixtures();
  await prisma.$disconnect();
});
it("keeps iOS opt-in separate from web clients and rejects client-controlled destinations", async () => {
  expect(
    (await start(request({ ...signin, redirect_uri: "example:/callback" })))
      .status,
  ).toBe(400);
  vi.stubEnv("GOOGLE_IOS_CLIENT_ID", "");
  expect((await options(request())).status).toBe(404);
  expect((await start(request(signin))).status).toBe(404);
  expect((await exchange(request({}))).status).toBe(404);
});
it("requires the iPhone verifier and permits only one exchange even under a race", async () => {
  const proof = await begin();
  await expect(
    consumeGoogleRequest(proof.state, proof.state),
  ).rejects.toBeInstanceOf(GoogleAuthError);
  expect(
    (await exchange(request({ ...proof, verifier: "b".repeat(43) }))).status,
  ).toBe(400);
  expect(provider).not.toHaveBeenCalled();
  const responses = await Promise.all([
    exchange(request(proof)),
    exchange(request(proof)),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 400]);
  expect(provider).toHaveBeenCalledOnce();
  const { token, user } = signInResponse.parse(
    await responses.find((r) => r.status === 201)!.json(),
  );
  expect((await validateSession(token)).user).toBeNull();
  expect((await validateSession(token, "MOBILE")).user?.id).toBe(user.id);
  expect((await finish(await begin())).user.id).toBe(user.id);
  expect((await options(request(undefined, token))).status).toBe(200);
  const reauth = await finish(
    await begin({ intent: "delete", locale: "en" }, token),
    token,
  );
  expect(
    (await validateSession(reauth.token, "MOBILE")).session
      ?.googleReauthenticatedAt,
  ).toBeInstanceOf(Date);
});
it("rejects expired flows and keeps browser credentials out of mobile requests", async () => {
  const proof = await begin();
  await prisma.googleAuthRequest.update({
    where: { stateHash: hashToken(proof.state) },
    data: { expiresAt: new Date(0) },
  });
  expect((await exchange(request(proof))).status).toBe(400);
  vi.stubEnv("GOOGLE_AUTH_ENABLED", "1");
  vi.stubEnv("GOOGLE_CLIENT_ID", "fixture");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "fixture");
  const web = await createGoogleRequest({ ...signin, intent: "sign-in" });
  expect((await exchange(request({ ...proof, state: web.state }))).status).toBe(
    400,
  );
  expect((await consumeGoogleRequest(web.state, web.state)).channel).toBe(
    "WEB",
  );
  expect(provider).not.toHaveBeenCalled();
});
it("refuses email-based linking, checks the password and binds the link to its original mobile session", async () => {
  provider.mockResolvedValue({ ...identity, email: accounts.owner.email });
  expect(await (await exchange(request(await begin()))).json()).toEqual({
    error: { code: "google_link_required" },
  });
  const first = await login();
  const other = await login();
  expect(
    (await start(request({ ...connect, password: "wrong" }, first.token)))
      .status,
  ).toBe(400);
  const proof = await begin(connect, first.token);
  expect((await exchange(request(proof, other.token))).status).toBe(400);
  expect((await exchange(request(proof))).status).toBe(400);
  const linked = await finish(proof, first.token);
  expect(linked.user.id).toBe(first.user.id);
  expect((await validateSession(first.token, "MOBILE")).user).toBeNull();
  expect((await validateSession(other.token, "MOBILE")).user?.id).toBe(
    first.user.id,
  );
  expect((await finish(await begin())).user.id).toBe(first.user.id);
});
it("rechecks five-minute confirmation and revocation when linking", async () => {
  const first = await login();
  const proof = await begin(connect, first.token);
  await prisma.googleAuthRequest.update({
    where: { stateHash: hashToken(proof.state) },
    data: { passwordConfirmedAt: new Date(0) },
  });
  expect((await exchange(request(proof, first.token))).status).toBe(409);
  const pending = await begin(connect, first.token);
  await prisma.session.delete({ where: { id: first.session.id } });
  expect((await exchange(request(pending, first.token))).status).toBe(401);
  expect(
    await prisma.authIdentity.count({ where: { userId: first.user.id } }),
  ).toBe(0);
});
it("enrolls an external mailbox only in the verification session", async () => {
  const email = "e2e-google-ios@example.test";
  provider.mockResolvedValue({ ...identity, email, emailVerified: false });
  const pending = await finish(await begin());
  expect(pending.user.emailVerified).toBe(false);
  const code = await generateEmailVerificationCode(pending.user.id, email);
  const verified = await verifyEmail(
    pending.user.id,
    email,
    code,
    hashToken(pending.token),
    "MOBILE",
  );
  expect(
    (await validateSession(verified.token, "MOBILE")).user?.emailVerified,
  ).toBe(true);
  expect((await finish(await begin())).user).toMatchObject({
    emailVerified: true,
    id: pending.user.id,
  });
});
