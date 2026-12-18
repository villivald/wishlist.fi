import { importPKCS8 } from "jose";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { prisma } from "@/lib/prisma";
import { mobileAccess } from "@/mobile-api/v1/access";
import { createAppleProvider, type createAppleRequest } from "./apple";

// Only the local API launcher configures these files. The test-only endpoint
// gate also rejects the production pilot before any file is opened.
export async function localAppleProvider<
  T extends ReturnType<typeof createAppleRequest>,
>(claimRequest: (state: string) => Promise<T | null>) {
  if (mobileAccess().mode !== "test") return null;
  const key = process.env.WISHLIST_APPLE_KEY_PATH;
  const teamId = process.env.WISHLIST_APPLE_TEAM;
  const grant = process.env.WISHLIST_APPLE_GRANT_PATH;
  const keyId = key && /^AuthKey_([A-Z0-9]{10})\.p8$/.exec(basename(key))?.[1];
  if (!key || !keyId || !teamId || !grant) return null;
  return createAppleProvider({
    bundleId: "fi.wishlist.mobile.sessions",
    teamId,
    keyId,
    signingKey: await importPKCS8(await readFile(key, "utf8"), "ES256"),
    encryptionKey: await readFile(grant),
    claimRequest,
  });
}

type Revoker = Pick<
  ReturnType<typeof createAppleProvider>,
  "revoke" | "grantSubject"
>;

export async function revokeDeletedAppleGrant(id: string, provider: Revoker) {
  const where = { id, userId: null, keyVersion: 1 };
  const grant = await prisma.appleGrant.findFirst({
    where,
    select: { ciphertext: true },
  });
  if (!grant) return;
  const subject = await provider.grantSubject(grant.ciphertext);
  // A retry can arrive after this person has signed up again. Do not
  // revoke their new authorization with the previous account's token.
  const active = await prisma.authIdentity.findUnique({
    where: { provider_subject: { provider: "apple", subject } },
    select: { userId: true },
  });
  if (!active) await provider.revoke(subject, grant.ciphertext);
  await prisma.appleGrant.deleteMany({
    where: { ...where, ciphertext: grant.ciphertext },
  });
}

// Deletion has already committed. Leave failed requests encrypted for retry.
export async function retryAppleRevocation(grantId?: string) {
  const provider = await localAppleProvider(async () => null);
  if (!provider) return;
  const pending = grantId
    ? [{ id: grantId }]
    : await prisma.appleGrant.findMany({
        where: { userId: null, keyVersion: 1 },
        select: { id: true },
        take: 10,
        orderBy: { id: "asc" },
      });
  const results = await Promise.allSettled(
    pending.map(({ id }) => revokeDeletedAppleGrant(id, provider)),
  );
  if (results.some((result) => result.status === "rejected"))
    throw new Error("Apple revocation pending");
}
