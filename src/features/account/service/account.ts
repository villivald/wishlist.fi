import { ZodError } from "zod";
import { retryAppleRevocation } from "@/features/auth/service/apple-grants";
import { GOOGLE_REAUTH_MS } from "@/features/auth/service/google";
import {
  AuthError,
  consumeRateLimit,
  lockUser,
} from "@/features/auth/service/security";
import { detachBilling } from "@/features/billing/service/accounts";
import { syncBillingAccount } from "@/features/billing/service/sync";
import { attachStagedImage, detachImage } from "@/features/media/service/media";
import {
  checkImages,
  checkPosting,
  imageFields,
} from "@/features/moderation/service/posting";
import { verifyPasswordHash } from "@/features/password/utils/hash-and-verify";
import { requirePremium } from "@/features/premium/service/entitlements";
import { lockWishlist } from "@/features/wishlist/service/lock";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/utils/crypto";
import { deleteAccountSchema, profileSchema } from "./schemas";

const currentAccount = async (
  tx: Prisma.TransactionClient,
  userId: string,
  sessionId: string,
) => {
  const user = await tx.user.findFirst({
    where: {
      id: userId,
      emailVerified: true,
      sessions: { some: { id: sessionId, expiresAt: { gt: new Date() } } },
    },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      sessions: {
        where: { id: sessionId },
        select: { googleReauthenticatedAt: true },
      },
    },
  });

  if (!user) {
    throw new AuthError("Your session expired. Please sign in again.");
  }
  return user;
};

export const readProfile = (userId: string) =>
  prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      username: true,
      name: true,
      description: true,
      showPremiumBadge: true,
    },
  });

export const updateProfile = async (
  userId: string,
  sessionId: string,
  input: unknown,
  expected?: {
    username: string;
    name: string | null;
    description: string | null;
    settings?: {
      previousImageId: string | null;
      previousShowPremiumBadge: boolean;
      // undefined keeps the existing image, null removes it. Only a
      // server-staged upload may supply a replacement ID.
      replacement?: string | null;
    };
  },
) => {
  const data = profileSchema.parse(input);
  await consumeRateLimit("profile-change", userId, 30, 60 * 60 * 1000);

  try {
    return await prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      await currentAccount(tx, userId, sessionId);
      const current = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          showPremiumBadge: true,
          image: { select: { id: true, ...imageFields } },
          username: true,
          name: true,
          description: true,
        },
      });
      // Compare under the same lock as the update. A previous attempt may
      // have committed even if the device never received its response.
      const settings = expected?.settings;
      if (expected) {
        const imageId = current.image?.id ?? null;
        if (
          current.username === data.username &&
          current.name === (data.name || null) &&
          current.description === (data.description || null) &&
          (data.showPremiumBadge === undefined ||
            current.showPremiumBadge === data.showPremiumBadge) &&
          (!settings ||
            imageId ===
              (settings.replacement === undefined
                ? settings.previousImageId
                : settings.replacement))
        )
          return "unchanged" as const;
        if (
          current.username !== expected.username ||
          current.name !== expected.name ||
          current.description !== expected.description ||
          (settings &&
            (current.showPremiumBadge !== settings.previousShowPremiumBadge ||
              imageId !== settings.previousImageId))
        )
          return "stale" as const;
      }
      await checkPosting(tx, userId, {
        ...data,
        username: data.username ?? current.username,
      });
      if (settings?.replacement === undefined && current.image)
        await checkImages(tx, [current.image]);
      if (data.showPremiumBadge && !current.showPremiumBadge)
        await requirePremium(userId, tx);
      if (settings?.replacement === null)
        await detachImage(tx, userId, { kind: "avatar" });
      else if (settings?.replacement)
        await attachStagedImage(
          tx,
          userId,
          { kind: "avatar" },
          settings.replacement,
        );
      await tx.user.update({
        where: { id: userId },
        data: {
          username: data.username,
          name: data.name || null,
          description: data.description || null,
          showPremiumBadge: data.showPremiumBadge,
        },
      });
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ZodError([
        {
          code: "custom",
          path: ["username"],
          message: "This username is taken. Choose another.",
        },
      ]);
    throw error;
  }
};

const deletionImpact = async (tx: Prisma.TransactionClient, userId: string) => {
  const lists = await tx.wishlist.findMany({
    where: { ownerId: userId, archivedAt: null },
    orderBy: { id: "asc" },
    select: {
      id: true,
      title: true,
      memberships: {
        where: {
          userId: { not: userId },
          role: "ADMIN",
          user: { emailVerified: true },
        },
        orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
        take: 1,
        select: { userId: true, user: { select: { username: true } } },
      },
    },
  });
  const outcomes = lists.map(({ memberships, ...list }) => ({
    ...list,
    successor: memberships[0] ?? null,
  }));
  const reservations = await tx.reservation.findMany({
    where: { userId, endedAt: null },
    select: {
      id: true,
      groupEnabled: true,
      participants: {
        where: { status: "ACCEPTED" },
        select: { userId: true, acceptedAt: true },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { id: "asc" },
  });
  const groupMemberships = await tx.reservationParticipant.findMany({
    where: {
      userId,
      status: { in: ["PENDING", "ACCEPTED"] },
      reservation: { endedAt: null },
    },
    select: { id: true, status: true },
    orderBy: { id: "asc" },
  });
  const memberships = await tx.membership.findMany({
    where: { userId },
    select: { id: true, role: true },
    orderBy: { id: "asc" },
  });

  const billing = await tx.billingAccount.findMany({
    where: { userId },
    orderBy: { id: "asc" },
    select: {
      subscriptions: {
        where: { status: { not: "canceled" } },
        select: { id: true },
      },
      checkouts: { where: { closedAt: null }, select: { id: true } },
    },
  });

  return {
    subscriptionCount: billing.reduce(
      (sum, account) => sum + account.subscriptions.length,
      0,
    ),
    checkoutCount: billing.reduce(
      (sum, account) => sum + account.checkouts.length,
      0,
    ),
    outcomes,
    reservationCount: reservations.length,
    membershipCount: memberships.length,
    impactToken: hashToken(
      JSON.stringify({
        userId,
        outcomes,
        reservations,
        groupMemberships,
        memberships,
        billing,
      }),
    ),
  };
};

export const readDeletionImpact = async (userId: string) => {
  const impact = await prisma.$transaction((tx) => deletionImpact(tx, userId), {
    isolationLevel: "RepeatableRead",
  });

  return {
    impactToken: impact.impactToken,
    subscriptionCount: impact.subscriptionCount,
    checkoutCount: impact.checkoutCount,
    reservationCount: impact.reservationCount,
    membershipCount: impact.membershipCount,
    transferCount: impact.outcomes.filter((list) => list.successor).length,
    archiveCount: impact.outcomes.filter((list) => !list.successor).length,
    listCount: impact.outcomes.length,
    lists: impact.outcomes.slice(0, 20).map(({ id, title, successor }) => ({
      id,
      title,
      successor: successor?.user.username ?? null,
    })),
  };
};

export const deleteAccount = async (
  userId: string,
  sessionId: string,
  input: unknown,
) => {
  const data = deleteAccountSchema.parse(input);
  await consumeRateLimit("account-delete", userId, 5, 15 * 60 * 1000);
  const user = await currentAccount(prisma, userId, sessionId);

  if (
    user.passwordHash &&
    !(await verifyPasswordHash(user.passwordHash, data.password ?? ""))
  ) {
    throw new AuthError("Incorrect current password");
  }
  const checkGoogleConfirmation = (account: typeof user) => {
    if (
      !account.passwordHash &&
      (!account.sessions[0]?.googleReauthenticatedAt ||
        account.sessions[0].googleReauthenticatedAt.getTime() <
          Date.now() - GOOGLE_REAUTH_MS)
    )
      throw new AuthError(
        "Confirm with Google again before deleting your account.",
      );
  };
  checkGoogleConfirmation(user);

  const { billingIds, appleGrant } = await prisma.$transaction(
    async (tx) => {
      // Deletions can transfer to each other. Serialize this rare operation before
      // taking user/list locks; other account and content operations remain concurrent.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(8108, 1)::text`;
      await lockUser(tx, userId, true);
      const current = await currentAccount(tx, userId, sessionId);

      if (current.passwordHash !== user.passwordHash) {
        throw new AuthError("Your password changed. Please sign in again.");
      }
      checkGoogleConfirmation(current);

      // Lock every parent affected by cascades, in one consistent order.
      const affected = await tx.wishlist.findMany({
        where: {
          OR: [
            { ownerId: userId },
            { memberships: { some: { userId } } },
            {
              wishes: {
                some: {
                  OR: [
                    { authorId: userId },
                    {
                      reservations: {
                        some: {
                          OR: [
                            { userId },
                            { participants: { some: { userId } } },
                          ],
                        },
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      for (const list of affected) {
        await lockWishlist(tx, list.id);
      }

      const impact = await deletionImpact(tx, userId);
      if (impact.impactToken !== data.impactToken) {
        throw new AuthError(
          "Your lists or reservations changed. Refresh this page and review the updated summary before deleting.",
        );
      }

      for (const list of impact.outcomes) {
        await tx.wishlist.update({
          where: { id: list.id },
          data: list.successor
            ? { ownerId: list.successor.userId }
            : { ownerId: null, archivedAt: new Date() },
        });
      }

      // Previously archived content must not appear in the review page. Detach
      // any retained ownership without changing its original archive date.
      await tx.wishlist.updateMany({
        where: { ownerId: userId, archivedAt: { not: null } },
        data: { ownerId: null },
      });

      // Only the personal avatar is deleted. List/wish images belong to retained
      // content; archived images remain inaccessible under the media access policy.
      await tx.media.updateMany({
        where: { userId },
        data: { userId: null, cleanupAfter: new Date() },
      });
      // Cascades revoke all sessions/tokens/memberships/reservations, while wishes
      // retain their content with a null author. Archiving ends all other reservations.
      await tx.invitation.deleteMany({ where: { email: current.email } });
      const billing = await tx.billingAccount.findMany({
        where: { userId },
        select: { id: true },
      });
      await detachBilling(tx, userId);
      const { appleGrant } = await tx.user.delete({
        where: { id: userId },
        select: { appleGrant: { select: { id: true } } },
      });
      return { billingIds: billing.map((account) => account.id), appleGrant };
    },
    { timeout: 15_000 },
  );
  // The durable cancellation request survives account deletion and provider outages.
  await Promise.all([
    ...billingIds.map((id) => syncBillingAccount(id).catch(() => false)),
    appleGrant &&
      retryAppleRevocation(appleGrant.id).catch(() =>
        console.error("Apple revocation pending"),
      ),
  ]);
};
