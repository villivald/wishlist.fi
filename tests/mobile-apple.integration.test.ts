import { randomUUID } from "node:crypto";
import { afterAll, expect, it, vi } from "vitest";
import {
  deleteAccount,
  readDeletionImpact,
} from "@/features/account/service/account";
import { authenticate, resetPassword } from "@/features/auth/service/accounts";
import {
  AppleAuthError,
  resolveAppleAccount,
} from "@/features/auth/service/apple";
import * as grants from "@/features/auth/service/apple-grants";
import {
  appleAction,
  claimAppleRequest,
  finishAppleSignIn,
  startAppleRequest,
} from "@/features/auth/service/apple-sessions";
import { generatePasswordResetLink } from "@/features/password/utils/generate-password-reset-link";
import { hashPassword } from "@/features/password/utils/hash-and-verify";
import { createSession, validateSession } from "@/lib/lucia";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";

assertTestDatabase(process.env);
afterAll(async () => {
  await prisma.$disconnect();
});

it("keeps a returning Apple identity on the same account through web password setup", async () => {
  const subject = randomUUID();
  const email = `${subject}@example.test`;
  const resolve = (id: string, address?: string) =>
    prisma.$transaction((tx) =>
      resolveAppleAccount(tx, {
        subject: id,
        email: address,
        privateRelay: false,
      }),
    );
  expect(await resolve(subject)).toEqual({ kind: "email-required" });
  expect(await resolve(subject, email)).toEqual({ kind: "new" });

  const { id } = await prisma.user.create({
    data: {
      username: subject,
      email,
      emailVerified: true,
      identities: { create: { provider: "apple", subject } },
    },
    select: { id: true },
  });
  try {
    const linked = { kind: "linked", userId: id };
    expect(await resolve(subject)).toEqual(linked);
    expect(await resolve(subject, `changed-${email}`)).toEqual(linked);
    expect(await resolve(randomUUID(), email)).toEqual({
      kind: "link-required",
    });

    const device = randomUUID();
    await createSession(device, id, prisma, "MOBILE");
    const link = await generatePasswordResetLink(id);
    const password = randomUUID();
    await resetPassword(link.split("/").at(-1)!, password);
    expect((await validateSession(device, "MOBILE")).user).toBeNull();
    const web = await authenticate(email, password);
    expect(web.session.channel).toBe("WEB");
    expect(web.user.id).toBe(id);
    expect(await resolve(subject)).toEqual(linked);

    await prisma.authIdentity.update({
      where: { provider_subject: { provider: "apple", subject } },
      data: { pendingVerification: true },
    });
    await expect(resolve(subject, email)).rejects.toThrow(AppleAuthError);
  } finally {
    await prisma.user.delete({ where: { id } });
  }
});

it("accepts a request only once, including racing clients, and rejects expiry", async () => {
  const flow = (await startAppleRequest("fi"))!;
  const claims = await Promise.allSettled([
    claimAppleRequest(flow.state, null),
    claimAppleRequest(flow.state, null),
  ]);
  expect(claims.filter((result) => result.status === "fulfilled")).toEqual([
    {
      status: "fulfilled",
      value: expect.objectContaining({ ...flow, locale: "fi" }),
    },
  ]);
  const expired = (await startAppleRequest("en"))!;
  const where = { stateHash: hashToken(expired.state) };
  try {
    await prisma.appleAuthRequest.update({
      where,
      data: { expiresAt: new Date(0) },
    });
    await expect(claimAppleRequest(expired.state, null)).rejects.toThrow();
  } finally {
    await prisma.appleAuthRequest.deleteMany({ where });
  }
});

async function anonymousRequest() {
  const flow = (await startAppleRequest("fi"))!;
  return claimAppleRequest(flow.state, null);
}

it("returns to the same account without email and replaces its grant", async () => {
  const subject = randomUUID();
  const identity = {
    subject,
    email: `${subject}@privaterelay.appleid.com`,
    privateRelay: true,
  };
  const encryptedGrant = randomUUID();
  const token = await finishAppleSignIn({
    identity,
    request: await anonymousRequest(),
    encryptedGrant,
  });
  const { user } = await validateSession(token!, "MOBILE");
  const id = user!.id;
  try {
    expect(user).toMatchObject({
      email: identity.email,
      emailVerified: true,
      locale: "fi",
    });
    expect(await appleAction(id)).toBe("password-setup");
    expect((await validateSession(token!, "WEB")).user).toBeNull();
    const next = randomUUID();
    const second = await finishAppleSignIn({
      identity: { subject, privateRelay: false },
      request: await anonymousRequest(),
      encryptedGrant: next,
    });
    expect((await validateSession(second!, "MOBILE")).user?.id).toBe(id);
    expect(
      await prisma.appleGrant.findUnique({ where: { userId: id } }),
    ).toMatchObject({ ciphertext: next, keyVersion: 1 });
  } finally {
    await prisma.appleGrant.deleteMany({ where: { userId: id } });
    await prisma.user.delete({ where: { id } });
  }
});

it("requires explicit password linking on the original active device and rotates its session", async () => {
  const password = randomUUID();
  const subject = randomUUID();
  const email = `${subject}@example.test`;
  const identity = { subject, email, privateRelay: false };
  const encryptedGrant = randomUUID();
  const { id } = await prisma.user.create({
    data: {
      username: subject,
      email,
      emailVerified: true,
      passwordHash: await hashPassword(password),
    },
  });
  try {
    expect(
      await finishAppleSignIn({
        identity,
        request: await anonymousRequest(),
        encryptedGrant,
      }),
    ).toBeNull();
    expect(await appleAction(id)).toBe("connect");
    const first = await createSession(randomUUID(), id, prisma, "MOBILE");
    const original = randomUUID();
    const { id: sessionId } = await createSession(
      original,
      id,
      prisma,
      "MOBILE",
    );
    expect(
      await startAppleRequest("en", { sessionId, password: "incorrect" }),
    ).toBeNull();
    const stale = (await startAppleRequest("en", {
      sessionId: first.id,
      password,
    }))!;
    const request = await claimAppleRequest(stale.state, first.id);
    await prisma.session.delete({ where: { id: first.id } });
    await expect(
      finishAppleSignIn({ identity, request, encryptedGrant }),
    ).rejects.toThrow(AppleAuthError);
    // A native sheet may return before expiry, but the network exchange can finish later.
    const expiring = (await startAppleRequest("en", { sessionId, password }))!;
    const claimed = await claimAppleRequest(expiring.state, sessionId);
    await expect(
      finishAppleSignIn({
        identity,
        request: { ...claimed, expiresAt: new Date(0) },
        encryptedGrant,
      }),
    ).rejects.toThrow(AppleAuthError);
    expect((await validateSession(original, "MOBILE")).user?.id).toBe(id);
    expect(await appleAction(id)).toBe("connect");
    const flow = (await startAppleRequest("en", { sessionId, password }))!;
    await expect(claimAppleRequest(flow.state, null)).rejects.toThrow();
    await expect(claimAppleRequest(flow.state, first.id)).rejects.toThrow();
    const replacement = await finishAppleSignIn({
      identity,
      request: await claimAppleRequest(flow.state, sessionId),
      encryptedGrant,
    });
    expect((await validateSession(original, "MOBILE")).user).toBeNull();
    expect((await validateSession(replacement!, "MOBILE")).user?.id).toBe(id);
    expect(await appleAction(id)).toBe("connected");
  } finally {
    await prisma.appleGrant.deleteMany({ where: { userId: id } });
    await prisma.user.delete({ where: { id } });
  }
});

it.each([false, true])(
  "deletes both kinds of session and retries Apple only for a detached grant (rejoined: %s)",
  async (rejoined) => {
    const subject = randomUUID();
    const email = `${subject}@example.test`;
    const password = randomUUID();
    const ciphertext = randomUUID();
    const apple = { provider: "apple", subject };
    const { id, appleGrant } = await prisma.user.create({
      data: {
        username: subject,
        email,
        emailVerified: true,
        passwordHash: await hashPassword(password),
        identities: { create: apple },
        appleGrant: { create: { ciphertext, keyVersion: 1 } },
      },
      select: { id: true, appleGrant: { select: { id: true } } },
    });
    const grantId = appleGrant!.id;
    const provider = {
      grantSubject: vi.fn().mockResolvedValue(subject),
      revoke: vi
        .fn()
        .mockRejectedValueOnce(new AppleAuthError())
        .mockResolvedValue(undefined),
    };
    const retry = vi
      .spyOn(grants, "retryAppleRevocation")
      .mockImplementation(async (target) => {
        if (target === grantId)
          await grants.revokeDeletedAppleGrant(target, provider);
      });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await grants.revokeDeletedAppleGrant(grantId, provider);
      expect(provider.grantSubject).not.toHaveBeenCalled();
      const browser = randomUUID(),
        device = randomUUID();
      const web = await createSession(browser, id);
      await createSession(device, id, prisma, "MOBILE");
      const { impactToken } = await readDeletionImpact(id);
      await deleteAccount(id, web.id, {
        password,
        confirmation: "DELETE",
        impactToken,
      });
      expect(retry).toHaveBeenCalledWith(grantId);
      expect(log).toHaveBeenCalledWith("Apple revocation pending");
      expect(provider.revoke).toHaveBeenCalledWith(subject, ciphertext);
      expect((await validateSession(browser)).user).toBeNull();
      expect((await validateSession(device, "MOBILE")).user).toBeNull();
      expect(
        await prisma.appleGrant.findUnique({ where: { id: grantId } }),
      ).toMatchObject({ userId: null, ciphertext });
      if (rejoined)
        await prisma.user.create({
          data: {
            username: subject,
            email,
            emailVerified: true,
            identities: { create: apple },
          },
        });
      await grants.revokeDeletedAppleGrant(grantId, provider);
      expect(provider.revoke).toHaveBeenCalledTimes(rejoined ? 1 : 2);
      expect(
        await prisma.appleGrant.findUnique({ where: { id: grantId } }),
      ).toBeNull();
    } finally {
      retry.mockRestore();
      log.mockRestore();
      await prisma.appleGrant.deleteMany({ where: { id: grantId } });
      await prisma.user.deleteMany({ where: { email } });
    }
  },
);
