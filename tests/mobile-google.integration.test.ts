import "./isolated-source-limits";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as exchange } from "@/app/api/v1/google/exchange/route";
import { GET as options } from "@/app/api/v1/google/route";
import { POST as start } from "@/app/api/v1/google/start/route";
import {
  authenticate,
  resetPassword,
  verifyEmail,
} from "@/features/auth/service/accounts";
import {
  consumeGoogleRequest,
  createGoogleRequest,
  finishGoogleSignIn,
  GoogleAuthError,
  googleChallenge,
} from "@/features/auth/service/google";
import { generateEmailVerificationCode } from "@/features/auth/utils/generate-email-verification-code";
import { generatePasswordResetLink } from "@/features/password/utils/generate-password-reset-link";
import { hashPassword } from "@/features/password/utils/hash-and-verify";
import { validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { googleStartResponse, signInResponse } from "@/mobile-api/v1/contracts";
import { hashToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
import { accounts } from "../e2e/seed";

const { provider } = vi.hoisted(() => ({ provider: vi.fn() }));
vi.mock("@/features/auth/service/google", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/service/google")>()),
  exchangeGoogleCode: provider,
}));
assertTestDatabase(process.env);
const clientId = "123456-mobile.apps.googleusercontent.com";
const requests = new Set<string>();
let identity: { subject: string; email: string; emailVerified: boolean };
let email: string;
let external: string;
const signin = { intent: "sign-in", locale: "en" };
const connect = {
  intent: "connect",
  locale: "fi",
  password: accounts.owner.password,
};
const login = () => authenticate(email, accounts.owner.password, "MOBILE");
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
  requests.add(hashToken(state));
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
  const subject = randomUUID();
  identity = { subject, email: `${subject}@gmail.com`, emailVerified: true };
  email = `owner-${subject}@example.test`;
  external = `${subject}@example.test`;
  await prisma.user.create({
    data: {
      email,
      username: subject,
      passwordHash: await hashPassword(accounts.owner.password),
      emailVerified: true,
    },
  });
  vi.stubEnv("GOOGLE_IOS_CLIENT_ID", clientId);
  provider.mockResolvedValue(identity);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await prisma.googleAuthRequest.deleteMany({
    where: { stateHash: { in: [...requests] } },
  });
  requests.clear();
  await prisma.user.deleteMany({
    where: { email: { in: [email, identity.email, external] } },
  });
});
afterAll(() => prisma.$disconnect());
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
  requests.add(hashToken(web.state));
  expect((await exchange(request({ ...proof, state: web.state }))).status).toBe(
    400,
  );
  expect((await consumeGoogleRequest(web.state, web.state)).channel).toBe(
    "WEB",
  );
  expect(provider).not.toHaveBeenCalled();
});
it("refuses email-based linking, checks the password and binds the link to its original mobile session", async () => {
  provider.mockResolvedValue({ ...identity, email });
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
  const email = external;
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

it("keeps a second linking attempt from replacing an existing Google connection", async () => {
  const first = await login();
  const second = await login();
  const one = await begin(connect, first.token);
  const two = await begin(connect, second.token);
  await finish(one, first.token);
  provider.mockResolvedValue({ ...identity, subject: randomUUID() });
  expect((await exchange(request(two, second.token))).status).toBe(409);
  expect((await validateSession(second.token, "MOBILE")).user?.id).toBe(
    second.user.id,
  );
  expect(
    await prisma.authIdentity.findMany({
      where: { userId: first.user.id },
      select: { subject: true },
    }),
  ).toEqual([{ subject: identity.subject }]);
});
it("keeps the web connection when the same Google chooser is still open on iPhone", async () => {
  vi.stubEnv("GOOGLE_AUTH_ENABLED", "1");
  vi.stubEnv("GOOGLE_CLIENT_ID", "fixture");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "fixture");
  const phone = await login();
  const proof = await begin(connect, phone.token);
  const web = await authenticate(email, accounts.owner.password);
  const flow = await createGoogleRequest({
    ...connect,
    intent: "connect",
    sessionId: web.session.id,
  });
  requests.add(hashToken(flow.state));
  const result = await finishGoogleSignIn(
    identity,
    await consumeGoogleRequest(flow.state, flow.state),
    web.session.id,
  );
  expect(result.user.id).toBe(phone.user.id);
  expect((await validateSession(web.token)).user).toBeNull();
  expect((await exchange(request(proof, phone.token))).status).toBe(409);
  expect((await validateSession(phone.token, "MOBILE")).user?.id).toBe(
    phone.user.id,
  );
  expect((await validateSession(result.token)).user?.id).toBe(phone.user.id);
});
it("binds external verification to the latest enrollment and removes a pending link on recovery", async () => {
  provider.mockResolvedValue({
    ...identity,
    email: external,
    emailVerified: false,
  });
  const first = await finish(await begin());
  const latest = await finish(await begin());
  expect(latest.user.id).toBe(first.user.id);
  expect((await validateSession(first.token, "MOBILE")).user).toBeNull();
  const code = await generateEmailVerificationCode(latest.user.id, external);
  await expect(
    verifyEmail(
      first.user.id,
      external,
      code,
      hashToken(first.token),
      "MOBILE",
    ),
  ).rejects.toThrow();
  const reset = await generatePasswordResetLink(latest.user.id);
  await resetPassword(reset.split("/").at(-1)!, accounts.owner.password);
  expect(
    await prisma.authIdentity.count({ where: { userId: latest.user.id } }),
  ).toBe(0);
  expect((await validateSession(latest.token, "MOBILE")).user).toBeNull();
  expect((await exchange(request(await begin()))).status).toBe(409);
});
