import {
  createRemoteJWKSet,
  EncryptJWT,
  jwtDecrypt,
  jwtVerify,
  SignJWT,
} from "jose";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";

const issuer = "https://appleid.apple.com";
const keys = createRemoteJWKSet(new URL("/auth/keys", issuer), {
  timeoutDuration: 5000,
});

const flag = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((value) => value === true || value === "true");
const claims = z.object({
  sub: z.string().min(1).max(255).regex(/^\S+$/),
  email: z
    .union([z.literal(""), z.string().trim().toLowerCase().email().max(254)])
    .optional(),
  email_verified: flag.optional(),
  is_private_email: flag.optional(),
});
const opaque = z.string().min(1).max(16384).regex(/^\S+$/);
const challenge = z.base64url().length(43);
const tokenReply = z.object({ id_token: opaque, refresh_token: opaque });

type AppleConfig<T extends AppleRequest> = {
  bundleId: string;
  teamId: string;
  keyId: string;
  signingKey: CryptoKey;
  encryptionKey: Uint8Array;
  // Atomically consume the server's original request, returning null on replay.
  claimRequest: (state: string) => Promise<T | null>;
};

export class AppleAuthError extends Error {
  constructor() {
    super("Apple authentication failed");
  }
}

export function createAppleRequest() {
  return {
    state: randomBytes(32).toString("base64url"),
    nonce: randomBytes(32).toString("base64url"),
    expiresAt: new Date(Date.now() + 5 * 60_000),
  };
}

type AppleRequest = ReturnType<typeof createAppleRequest>;
export type AppleIdentity = {
  subject: string;
  email?: string;
  privateRelay: boolean;
};
type AppleResponse = {
  state: string;
  identityToken: string;
  authorizationCode: string;
};

// Server only. No signing material or provider tokens belong in the app session.
export function createAppleProvider<T extends AppleRequest>({
  bundleId,
  teamId,
  keyId,
  signingKey,
  encryptionKey,
  claimRequest,
}: AppleConfig<T>) {
  if (
    !/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(bundleId) ||
    !/^[A-Z0-9]{10}$/.test(teamId) ||
    !/^[A-Z0-9]{10}$/.test(keyId) ||
    encryptionKey.byteLength !== 32
  )
    throw new AppleAuthError();

  async function post(
    path: "/auth/token" | "/auth/revoke",
    fields: Record<string, string>,
  ) {
    const now = Math.floor(Date.now() / 1000);
    const secret = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: keyId })
      .setIssuer(teamId)
      .setSubject(bundleId)
      .setAudience(issuer)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(signingKey);
    const response = await fetch(new URL(path, issuer), {
      method: "POST",
      body: new URLSearchParams({
        client_id: bundleId,
        client_secret: secret,
        ...fields,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (response.status !== 200) throw new AppleAuthError();
    return response;
  }

  async function verify(token: string, nonce: string, code: string) {
    const { payload } = await jwtVerify(opaque.parse(token), keys, {
      issuer,
      audience: bundleId,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "iat", "exp", "nonce"],
      maxTokenAge: "5m",
      clockTolerance: 30,
    });
    if (
      payload.aud !== bundleId ||
      payload.nonce !== nonce ||
      (payload.azp !== undefined && payload.azp !== bundleId)
    )
      throw new AppleAuthError();
    if (payload.c_hash !== undefined) {
      const digest = createHash("sha256")
        .update(code)
        .digest()
        .subarray(0, 16)
        .toString("base64url");
      if (payload.c_hash !== digest) throw new AppleAuthError();
    }
    return claims.parse(payload);
  }

  async function exchange(response: AppleResponse) {
    try {
      const state = challenge.parse(response.state);
      const code = opaque.parse(response.authorizationCode);
      const request = await claimRequest(state);
      if (
        !request ||
        request.state !== state ||
        !(request.expiresAt.getTime() > Date.now())
      )
        throw new AppleAuthError();
      const nonce = challenge.parse(request.nonce);
      const native = await verify(response.identityToken, nonce, code);
      const result = await post("/auth/token", {
        grant_type: "authorization_code",
        code,
      });
      const tokens = tokenReply.parse(await result.json());
      const account = await verify(tokens.id_token, nonce, code);
      if (account.sub !== native.sub) throw new AppleAuthError();

      // An existing link is identified by subject alone. Never infer a link
      // from the address, which may be omitted on a subsequent authorization.
      const email =
        account.email && account.email_verified ? account.email : undefined;
      const identity: AppleIdentity = {
        subject: account.sub,
        email,
        privateRelay:
          !!email &&
          (account.is_private_email === true ||
            email.endsWith("@privaterelay.appleid.com")),
      };
      const encryptedGrant = await seal(
        account.sub,
        tokens.refresh_token,
        encryptionKey,
      );
      return { identity, encryptedGrant, request };
    } catch {
      // Validation and transport errors can include the raw provider payload.
      throw new AppleAuthError();
    }
  }

  function seal(subject: string, refreshToken: string, key: Uint8Array) {
    return new EncryptJWT({ refreshToken })
      .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
      .setIssuer(teamId)
      .setAudience(bundleId)
      .setSubject(subject)
      .setIssuedAt()
      .encrypt(key);
  }

  async function open(encryptedGrant: string) {
    try {
      const { payload } = await jwtDecrypt(encryptedGrant, encryptionKey, {
        issuer: teamId,
        audience: bundleId,
        keyManagementAlgorithms: ["dir"],
        contentEncryptionAlgorithms: ["A256GCM"],
      });
      return {
        subject: claims.shape.sub.parse(payload.sub),
        refreshToken: opaque.parse(payload.refreshToken),
      };
    } catch {
      throw new AppleAuthError();
    }
  }

  async function reencrypt(encryptedGrant: string, nextKey: Uint8Array) {
    if (nextKey.byteLength !== 32) throw new AppleAuthError();
    const { subject, refreshToken } = await open(encryptedGrant);
    return seal(subject, refreshToken, nextKey);
  }

  async function revoke(subject: string, encryptedGrant: string) {
    try {
      const grant = await open(encryptedGrant);
      if (grant.subject !== subject) throw new AppleAuthError();
      await post("/auth/revoke", {
        token: grant.refreshToken,
        token_type_hint: "refresh_token",
      });
    } catch {
      throw new AppleAuthError();
    }
  }

  // After deletion the authenticated ciphertext is the only remaining
  // record of the subject. Never return the refresh token to the caller.
  async function grantSubject(encryptedGrant: string) {
    return (await open(encryptedGrant)).subject;
  }

  return { exchange, revoke, grantSubject, reencrypt };
}

// Use inside the account transaction. A matching address alone never signs in.
export async function resolveAppleAccount(
  tx: Prisma.TransactionClient,
  { subject, email }: AppleIdentity,
) {
  const link = await tx.authIdentity.findUnique({
    where: { provider_subject: { provider: "apple", subject } },
    select: { userId: true, pendingVerification: true },
  });
  if (link?.pendingVerification) throw new AppleAuthError();
  if (link) return { kind: "linked", userId: link.userId } as const;
  if (!email) return { kind: "email-required" } as const;
  const existing = await tx.user.findUnique({
    where: { email },
    select: { id: true },
  });
  return existing
    ? ({ kind: "link-required" } as const)
    : ({ kind: "new" } as const);
}
