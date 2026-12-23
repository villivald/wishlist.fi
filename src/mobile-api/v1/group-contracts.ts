import { z } from "zod";
import { emailSchema, usernameSchema } from "@/features/auth/service/schemas";
import { wishlistIdSchema as id } from "@/features/wishlist/service/schemas";
import { pageResponse } from "./contracts";
import { artwork, wishDetails } from "./records";

const confirmed = z.literal(true);
const person = z.strictObject({
  id,
  username: usernameSchema,
  name: z.string().nullable(),
});
const by = person.omit({ id: true }).nullable();
const expiresAt = z.iso.datetime();
const title = z.string().max(200);
export const groupInbox = pageResponse(
  z.strictObject({
    reservationId: id,
    invitationId: id,
    title,
    inviter: by,
    expiresAt,
  }),
);
export const groupStart = z.strictObject({
  listId: id,
  wishId: id,
  consent: confirmed,
});
export const groupAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("convert"), consent: confirmed }),
  z.strictObject({ action: z.literal("invite"), personId: id, confirmed }),
  z.strictObject({ action: z.literal("email"), email: emailSchema, confirmed }),
  z.strictObject({
    action: z.literal("withdraw"),
    invitationId: id,
    confirmed,
  }),
  z.strictObject({
    action: z.literal("accept"),
    invitationId: id,
    consent: confirmed,
  }),
  z.strictObject({ action: z.literal("decline"), invitationId: id, confirmed }),
  z.strictObject({ action: z.literal("remove"), personId: id, confirmed }),
  z.strictObject({ action: z.literal("transfer"), personId: id, confirmed }),
  z.strictObject({ action: z.literal("leave"), confirmed }),
  z.strictObject({ action: z.literal("cancel"), confirmed }),
]);
export const groupQuery = z.strictObject({
  query: z.string().trim().min(2).max(80),
});
export const groupMatches = z
  .array(person.extend({ image: artwork.nullable() }))
  .max(10);
const wish = wishDetails
  .pick({
    id: true,
    title: true,
    description: true,
    priceMinor: true,
    currency: true,
    priority: true,
  })
  .extend({ wishlistId: id, listTitle: title });
const base = { id, wish, enabled: z.boolean() };
export const groupDetails = z.discriminatedUnion("role", [
  z.strictObject({
    ...base,
    role: z.literal("invited"),
    invitationId: id,
    inviter: by,
    expiresAt,
  }),
  z.strictObject({
    ...base,
    role: z.enum(["organizer", "participant"]),
    people: z
      .array(
        person.extend({ organizer: z.boolean(), canTransfer: z.boolean() }),
      )
      .max(10),
    management: z
      .strictObject({
        occupied: z.int().min(1).max(10),
        limit: z.literal(10),
        favorites: z.array(person).max(12),
        invitations: z
          .array(
            z.strictObject({
              id,
              expiresAt,
              person: person.nullable(),
              email: emailSchema.nullable(),
            }),
          )
          .max(9),
      })
      .nullable(),
  }),
]);
export type GroupAction = z.infer<typeof groupAction>;
export type GroupDetails = z.infer<typeof groupDetails>;
export type GroupStart = z.infer<typeof groupStart>;
export type GroupPerson = z.infer<typeof person>;
