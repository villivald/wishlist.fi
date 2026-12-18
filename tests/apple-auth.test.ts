import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from "jose";
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  AppleAuthError,
  createAppleProvider,
  createAppleRequest,
} from "@/features/auth/service/apple";

const issuer = "https://appleid.apple.com";
const bundleId = "fi.wishlist.mobile.sessions";
const teamId = "TEAM123456";
const keyId = "KEY1234567";
const code = "unit-authorization-code";
const refresh = "unit-refresh-token";
const subject = "apple-user";
const encryptionKey = randomBytes(32);
const apple = await generateKeyPair("RS256");
const team = await generateKeyPair("ES256");
const other = await generateKeyPair("RS256");
const requests = new Map<string, ReturnType<typeof createAppleRequest>>();
const config = {
  bundleId,
  teamId,
  keyId,
  signingKey: team.privateKey,
  encryptionKey,
  async claimRequest(state: string) {
    const original = requests.get(state);
    requests.delete(state);
    return original ?? null;
  },
};
const provider = createAppleProvider(config);
const post = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
beforeAll(async () => {
  const key = {
    ...(await exportJWK(apple.publicKey)),
    alg: "RS256",
    kid: "unit-apple",
  };
  vi.stubGlobal("fetch", async (url: URL | string, init: RequestInit) =>
    String(url) === `${issuer}/auth/keys`
      ? Response.json({ keys: [key] })
      : post(String(url), init),
  );
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  requests.clear();
  post.mockReset();
});

type Claims = Record<string, unknown>;
async function prepare(
  native: Claims = {},
  exchanged: Claims = {},
  key = apple.privateKey,
) {
  const request = createAppleRequest();
  requests.set(request.state, request);
  const now = Math.floor(Date.now() / 1000);
  const token = (claims: Claims, signingKey = apple.privateKey) =>
    new SignJWT({
      iss: issuer,
      sub: subject,
      aud: bundleId,
      nonce: request.nonce,
      iat: now,
      exp: now + 300,
      c_hash: createHash("sha256")
        .update(code)
        .digest()
        .subarray(0, 16)
        .toString("base64url"),
      ...claims,
    })
      .setProtectedHeader({ alg: "RS256", kid: "unit-apple" })
      .sign(signingKey);
  const response = {
    state: request.state,
    identityToken: await token(native, key),
    authorizationCode: code,
  };
  const id_token = await token(exchanged);
  post.mockResolvedValueOnce(
    Response.json({ id_token, refresh_token: refresh }),
  );
  return { request, response, id_token };
}

async function checkPost(
  index: number,
  path: string,
  fields: Record<string, string>,
) {
  const [url, init] = post.mock.calls[index];
  expect(url).toBe(`${issuer}/auth/${path}`);
  expect(init).toMatchObject({
    method: "POST",
    cache: "no-store",
    redirect: "error",
  });
  const body = Object.fromEntries(init.body as URLSearchParams);
  expect(body).toEqual({
    client_id: bundleId,
    client_secret: expect.any(String),
    ...fields,
  });
  const { payload, protectedHeader } = await jwtVerify(
    body.client_secret,
    team.publicKey,
    {
      algorithms: ["ES256"],
      issuer: teamId,
      audience: issuer,
      subject: bundleId,
    },
  );
  expect(protectedHeader.kid).toBe(keyId);
  expect(payload.exp! - payload.iat!).toBe(300);
}

it("exchanges once, keeps the relay address and revokes with an encrypted grant", async () => {
  const { response } = await prepare(
    {},
    {
      email: "Alias@privaterelay.appleid.com",
      email_verified: "true",
      is_private_email: "true",
      name: "Excluded",
    },
  );
  const result = await provider.exchange(response);
  expect(result.identity).toEqual({
    subject,
    email: "alias@privaterelay.appleid.com",
    privateRelay: true,
  });
  expect(JSON.stringify(result)).not.toContain(refresh);
  await expect(provider.exchange(response)).rejects.toThrow(AppleAuthError);
  expect(post).toHaveBeenCalledTimes(1);
  await checkPost(0, "token", { grant_type: "authorization_code", code });
  post.mockResolvedValue(new Response(null, { status: 200 }));
  await provider.revoke(subject, result.encryptedGrant);
  await provider.revoke(subject, result.encryptedGrant);
  await checkPost(1, "revoke", {
    token: refresh,
    token_type_hint: "refresh_token",
  });
  expect(post).toHaveBeenCalledTimes(3);
});

it.each([
  [
    {
      email: "User@example.test",
      email_verified: true,
      is_private_email: "false",
    },
    "user@example.test",
    false,
  ],
  [{ email: "user@example.test", email_verified: "false" }, undefined, false],
  [{ email: "user@example.test", email_verified: false }, undefined, false],
  [
    { email: "user@privaterelay.appleid.com", email_verified: true },
    "user@privaterelay.appleid.com",
    true,
  ],
  [{ email: "", email_verified: true }, undefined, false],
  [{}, undefined, false],
] as const)(
  "uses the subject even when email is unavailable (%j)",
  async (claims, email, privateRelay) => {
    const { response } = await prepare(
      { c_hash: undefined },
      { ...claims, c_hash: undefined },
    );
    expect((await provider.exchange(response)).identity).toEqual({
      subject,
      email,
      privateRelay,
    });
  },
);

it.each([
  { iss: "https://other.example.test" },
  { aud: "other.app" },
  { aud: [bundleId, "other.app"] },
  { azp: "other.app" },
  { nonce: "wrong" },
  { nonce: undefined },
  { sub: "" },
  { sub: 123 },
  { iat: 0 },
  { exp: 0 },
  { exp: undefined },
  { c_hash: "invalid" },
])(
  "rejects an invalid native claim before sending the code (%j)",
  async (claims) => {
    const { response } = await prepare(claims);
    await expect(provider.exchange(response)).rejects.toThrow(AppleAuthError);
    expect(post).not.toHaveBeenCalled();
  },
);

it("rejects an unknown or expired request, forged signature and substituted code", async () => {
  const { request, response } = await prepare();
  const forged = await prepare({}, {}, other.privateKey);
  const swapped = await prepare();
  await expect(
    provider.exchange({ ...response, state: swapped.request.nonce }),
  ).rejects.toThrow(AppleAuthError);
  request.expiresAt = new Date(0);
  await expect(provider.exchange(response)).rejects.toThrow(AppleAuthError);
  await expect(provider.exchange(forged.response)).rejects.toThrow(
    AppleAuthError,
  );
  await expect(
    provider.exchange({ ...swapped.response, authorizationCode: "changed" }),
  ).rejects.toThrow(AppleAuthError);
  expect(post).not.toHaveBeenCalled();
});

it.each([
  { sub: "different" },
  { aud: "other.app" },
  { nonce: "wrong" },
  { email_verified: "yes" },
  { email: "invalid" },
])("verifies the second token independently (%j)", async (claims) => {
  const { response } = await prepare({}, claims);
  await expect(provider.exchange(response)).rejects.toThrow(AppleAuthError);
  expect(post).toHaveBeenCalledTimes(1);
});

it("fails closed on missing grants, transport errors and unsuccessful revocation", async () => {
  const first = await prepare();
  post
    .mockReset()
    .mockResolvedValueOnce(Response.json({ id_token: first.id_token }));
  await expect(provider.exchange(first.response)).rejects.toThrow(
    AppleAuthError,
  );
  const second = await prepare();
  post.mockReset().mockRejectedValueOnce(new Error(refresh));
  await expect(provider.exchange(second.response)).rejects.toThrow(
    /^Apple authentication failed$/,
  );
  const { encryptedGrant } = await provider.exchange(
    (await prepare()).response,
  );
  post.mockResolvedValueOnce(new Response(refresh, { status: 400 }));
  await expect(provider.revoke(subject, encryptedGrant)).rejects.toThrow(
    /^Apple authentication failed$/,
  );
});

it("rejects changed grants and mismatched account, team, app or key before revocation", async () => {
  const { encryptedGrant } = await provider.exchange(
    (await prepare()).response,
  );
  const parts = encryptedGrant.split(".");
  parts[3] = (parts[3][0] === "A" ? "B" : "A") + parts[3].slice(1);
  await expect(provider.revoke(subject, parts.join("."))).rejects.toThrow(
    AppleAuthError,
  );
  for (const id of ["", "other-user"]) {
    await expect(provider.revoke(id, encryptedGrant)).rejects.toThrow(
      AppleAuthError,
    );
  }
  for (const overrides of [
    { teamId: "TEAM987654" },
    { bundleId: "other.app" },
    { encryptionKey: randomBytes(32) },
  ]) {
    const otherProvider = createAppleProvider({ ...config, ...overrides });
    await expect(otherProvider.revoke(subject, encryptedGrant)).rejects.toThrow(
      AppleAuthError,
    );
  }
  expect(post).toHaveBeenCalledTimes(1);
});

it("rotates the encryption key without returning a refresh token or changing the subject", async () => {
  const { encryptedGrant } = await provider.exchange(
    (await prepare()).response,
  );
  const nextKey = randomBytes(32);
  const updated = await provider.reencrypt(encryptedGrant, nextKey);
  expect(updated).not.toContain(refresh);
  const next = createAppleProvider({ ...config, encryptionKey: nextKey });
  expect(await next.grantSubject(updated)).toBe(subject);
  await expect(provider.grantSubject(updated)).rejects.toThrow(AppleAuthError);
  await expect(next.grantSubject(encryptedGrant)).rejects.toThrow(
    AppleAuthError,
  );
  post.mockResolvedValueOnce(new Response(null, { status: 200 }));
  await next.revoke(subject, updated);
  await checkPost(1, "revoke", {
    token: refresh,
    token_type_hint: "refresh_token",
  });
});
