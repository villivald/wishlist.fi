import { AuthError, RateLimitError } from "@/features/auth/service/security";
import { contactableBy } from "@/features/moderation/service/contact";
import { PremiumError } from "@/features/premium/service/entitlements";
import { limitSharing, refreshSharing } from "@/features/sharing/changes";
import { SharingError } from "@/features/sharing/service/access";
import { deliverInvitations } from "@/features/sharing/service/delivery";
import {
  acceptInvitation,
  activeInvitation,
  inviteMember,
  readInvitation,
  revokeInvitation,
} from "@/features/sharing/service/invitations";
import {
  changeMemberRole,
  removeMember,
  transferOwnership,
} from "@/features/sharing/service/members";
import { readSharing } from "@/features/sharing/service/queries";
import { listAccess } from "@/features/wishlist/list-access";
import {
  manageableLists,
  readableLists,
} from "@/features/wishlist/service/access";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import { revalidatePath } from "@/i18n/server-navigation";
import { prisma } from "@/lib/prisma";
import { invitationPath } from "@/paths";
import { managementPageSize, maxPage } from "@/utils/pagination";
import { pageQuery } from "./contracts";
import {
  ApiError,
  dailyEndpoint,
  deviceSession,
  done,
  json,
  readJsonBody,
} from "./http";
import {
  acceptRequest,
  accessDetails,
  incomingPage,
  invitationDetail,
  joinedList,
  sharingChange,
} from "./sharing-contracts";

type Context<Key extends string> = { params: Promise<Record<Key, string>> };
const missing = () => new ApiError(404, "not_found");
export function validId(id: string) {
  if (!wishlistIdSchema.safeParse(id).success)
    throw new ApiError(400, "invalid_request");
  return id;
}
export function page(request: Request, key: string) {
  const parsed = pageQuery.safeParse(
    new URL(request.url).searchParams.get(key) ?? undefined,
  );
  if (!parsed.success) throw new ApiError(400, "invalid_request");
  return parsed.data;
}
export async function actor(request: Request) {
  const { user, session } = await deviceSession(request);
  if (!user.emailVerified) throw new ApiError(403, "verification_required");
  return { id: user.id, session: session.id, email: user.email };
}
export async function change<T>(userId: string, operation: () => Promise<T>) {
  await limitSharing(userId);
  try {
    return await operation();
  } catch (error) {
    if (error instanceof PremiumError)
      throw new ApiError(403, "premium_required");
    if (error instanceof SharingError) throw new ApiError(409, "unavailable");
    if (error instanceof RateLimitError) throw error;
    if (error instanceof AuthError) throw new ApiError(401, "session_required");
    throw error;
  }
}
export const sharing = dailyEndpoint(
  async (request, context: Context<"listId">) => {
    const { id } = await actor(request);
    const listId = validId((await context.params).listId);
    const data = await readSharing(
      listId,
      id,
      page(request, "members"),
      page(request, "pending"),
    );
    if (
      !data ||
      !(await prisma.wishlist.findFirst({
        where: { id: listId, ownerId: data.ownerId, ...manageableLists(id) },
        select: { id: true },
      }))
    )
      throw missing();
    return json(
      accessDetails.parse({
        id: listId,
        title: data.title,
        access: listAccess(data),
        premium: data.premium,
        owner: data.ownerId === id,
        guestCount: data._count.guestLinks,
        memberCount: data._count.memberships,
        inviteCount: data._count.invitations,
        membersPage: data.membersPage,
        memberPages: data.memberPages,
        invitationsPage: data.invitationsPage,
        invitationPages: data.invitationPages,
        members: data.memberships.map((m) => ({
          id: m.id,
          username: m.user.username,
          role: m.role,
          owner: m.userId === data.ownerId,
          self: m.userId === id,
          canTransfer: m.canTransfer,
        })),
        invitations: data.invitations.map((i) => ({
          id: i.id,
          recipient: i.recipient ? `@${i.recipient.username}` : i.email,
          role: i.role,
          expiresAt: i.expiresAt.toISOString(),
          status:
            i.expiresAt.getTime() <= Date.now()
              ? "expired"
              : i.deliveryFailedAt
                ? "failed"
                : i.sentAt
                  ? "sent"
                  : "queued",
        })),
        favorites: data.favorites.map(({ id, username }) => ({ id, username })),
        previous: data.previousRecipients,
      }),
    );
  },
  ["members", "pending"],
);

export const manageSharing = dailyEndpoint(
  async (request, context: Context<"listId">) => {
    const { id, session } = await actor(request);
    const listId = validId((await context.params).listId);
    const input = await readJsonBody(request, sharingChange);
    await change(id, async () => {
      switch (input.action) {
        case "invite": {
          const { id: invitationId } = await inviteMember(
            id,
            session,
            listId,
            input,
            input.locale,
            input.username,
          );
          // A saved invitation remains queued if immediate delivery is interrupted.
          await deliverInvitations(invitationId).catch(() =>
            console.error("Invitation delivery queued for retry"),
          );
          break;
        }
        case "revoke":
          await revokeInvitation(id, session, listId, input.invitationId);
          revalidatePath(invitationPath(input.invitationId));
          break;
        case "role":
          await changeMemberRole(
            id,
            session,
            listId,
            input.membershipId,
            input.role === "ADMIN" ? "MEMBER" : "ADMIN",
            input,
          );
          break;
        case "remove":
          await removeMember(
            id,
            session,
            listId,
            input.membershipId,
            undefined,
            input,
          );
          break;
        case "transfer":
          await transferOwnership(
            id,
            session,
            listId,
            input.membershipId,
            input.username,
          );
          break;
      }
    });
    refreshSharing(listId);
    return done();
  },
);

export const incoming = dailyEndpoint(async (request) => {
  const { id, email } = await actor(request);
  const number = page(request, "page");
  // Read only invitation metadata. Check all inviter/list pairs together
  // so a full page does not trigger a set of permission queries per row.
  const candidates = await prisma.invitation.findMany({
    where: {
      ...activeInvitation(),
      email,
      OR: [{ recipientId: null }, { recipientId: id }],
      inviter: { emailVerified: true, ...contactableBy(id) },
      wishlist: { archivedAt: null, owner: contactableBy(id) },
    },
    select: {
      id: true,
      inviterId: true,
      wishlistId: true,
      role: true,
      expiresAt: true,
      wishlist: { select: { publication: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (number - 1) * managementPageSize,
    take: managementPageSize + 1,
  });
  const rows = candidates.slice(0, managementPageSize);
  const admins = rows.length
    ? await prisma.membership.findMany({
        where: {
          role: "ADMIN",
          user: { emailVerified: true },
          OR: rows.map((row) => ({
            userId: row.inviterId,
            wishlistId: row.wishlistId,
          })),
        },
        select: {
          userId: true,
          wishlistId: true,
          user: { select: { username: true } },
        },
      })
    : [];
  const items = rows.flatMap((row) => {
    const admin = admins.find(
      (m) => m.userId === row.inviterId && m.wishlistId === row.wishlistId,
    );
    return admin
      ? [
          {
            id: row.id,
            invitedBy: admin.user.username,
            role: row.role,
            hidden: row.wishlist.publication === "DRAFT",
            expiresAt: row.expiresAt.toISOString(),
          },
        ]
      : [];
  });
  return json(
    incomingPage.parse({
      page: number,
      hasNext: number < maxPage && candidates.length > managementPageSize,
      items,
    }),
  );
}, "page");
export const invitation = dailyEndpoint(
  async (request, context: Context<"invitationId">) => {
    const { id } = await actor(request);
    const detail = await readInvitation(
      validId((await context.params).invitationId),
      id,
    );
    if (!detail) throw missing();
    return json(
      invitationDetail.parse({
        ...detail,
        expiresAt: detail.expiresAt.toISOString(),
      }),
    );
  },
);
export const accept = dailyEndpoint(
  async (request, context: Context<"invitationId">) => {
    const { id, session } = await actor(request);
    const invitationId = validId((await context.params).invitationId);
    const review = await readJsonBody(request, acceptRequest);
    const { listId } = await change(id, () =>
      acceptInvitation(id, session, invitationId, review),
    );
    refreshSharing(listId);
    revalidatePath(invitationPath(invitationId));
    const list = await prisma.wishlist.findFirst({
      where: { id: listId, ...readableLists(id) },
      select: { id: true },
    });
    return json(joinedList.parse({ listId: list?.id ?? null }));
  },
);
