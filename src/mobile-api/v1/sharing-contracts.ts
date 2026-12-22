import { z } from "zod";
import { emailSchema, usernameSchema } from "@/features/auth/service/schemas";
import {
  listAccessSchema,
  roleSchema,
} from "@/features/sharing/service/schemas";
import { wishlistIdSchema as id } from "@/features/wishlist/service/schemas";
import { locales } from "@/i18n/config";
import { managementPageSize, maxPage } from "@/utils/pagination";

const page = z.int().min(1).max(maxPage);
const invitationCard = z.strictObject({
  id,
  invitedBy: usernameSchema,
  role: roleSchema,
  hidden: z.boolean(),
  expiresAt: z.iso.datetime(),
});
export const incomingPage = z.strictObject({
  page,
  hasNext: z.boolean(),
  items: z.array(invitationCard).max(managementPageSize),
});
export const invitationDetail = invitationCard.extend({
  canAccept: z.boolean(),
});
export const acceptRequest = z.strictObject({
  confirmed: z.literal(true),
  role: roleSchema,
  hidden: z.boolean(),
  invitedBy: usernameSchema,
});
export const joinedList = z.strictObject({ listId: id.nullable() });
export const accessDetails = z.strictObject({
  id,
  title: z.string().min(1).max(200),
  access: listAccessSchema,
  premium: z.boolean(),
  owner: z.boolean(),
  guestCount: z.int().nonnegative(),
  memberCount: z.int().nonnegative(),
  inviteCount: z.int().nonnegative(),
  membersPage: page,
  memberPages: page,
  invitationsPage: page,
  invitationPages: page,
  members: z
    .array(
      z.strictObject({
        id,
        username: usernameSchema,
        role: roleSchema,
        owner: z.boolean(),
        self: z.boolean(),
        canTransfer: z.boolean(),
      }),
    )
    .max(managementPageSize),
  invitations: z
    .array(
      z.strictObject({
        id,
        recipient: z.string().max(254),
        role: roleSchema,
        expiresAt: z.iso.datetime(),
        status: z.enum(["failed", "expired", "sent", "queued"]),
      }),
    )
    .max(managementPageSize),
  favorites: z.array(z.strictObject({ id, username: usernameSchema })).max(12),
  previous: z
    .array(z.strictObject({ username: usernameSchema, email: emailSchema }))
    .max(12),
});
const confirmed = z.literal(true);
const member = {
  membershipId: id,
  username: usernameSchema,
  role: roleSchema,
  confirmed,
};
export const sharingChange = z.discriminatedUnion("action", [
  z
    .strictObject({
      action: z.literal("invite"),
      role: roleSchema,
      expectedAccess: listAccessSchema,
      shareAccess: z.enum(["KEEP", "PRIVATE"]),
      locale: z.enum(locales),
      confirmed,
      email: emailSchema.optional(),
      recipientId: id.max(100).optional(),
      username: usernameSchema.optional(),
    })
    .refine((data) =>
      data.recipientId ? !data.email && !!data.username : !!data.email,
    ),
  z.strictObject({ action: z.literal("revoke"), invitationId: id, confirmed }),
  z.strictObject({ action: z.literal("role"), ...member }),
  z.strictObject({
    action: z.literal("remove"),
    ...member,
    expectedAccess: listAccessSchema,
  }),
  z.strictObject({
    action: z.literal("transfer"),
    ...member,
    role: z.literal("ADMIN"),
  }),
]);
export type SharingChange = z.infer<typeof sharingChange>;
export type AccessDetails = z.infer<typeof accessDetails>;
export type InvitationDetail = z.infer<typeof invitationDetail>;
export type AcceptRequest = z.infer<typeof acceptRequest>;
