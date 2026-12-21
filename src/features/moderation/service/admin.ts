import { z } from "zod";
import { emailSchema, usernameSchema } from "@/features/auth/service/schemas";
import { lockUser } from "@/features/auth/service/security";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import { prisma } from "@/lib/prisma";
import { reportInput } from "../report";
import { lockOperator, operator, suspendSignIn } from "./operator";

const search = z.discriminatedUnion("by", [
  z.strictObject({
    by: z.literal("username"),
    query: z
      .string()
      .trim()
      .transform((value) => value.replace(/^@/, ""))
      .pipe(usernameSchema),
  }),
  z.strictObject({ by: z.literal("id"), query: wishlistIdSchema }),
  z.strictObject({ by: z.literal("email"), query: emailSchema }),
]);

export async function lookupAccount(sessionId: string, input: unknown) {
  const parsed = search.safeParse(input);
  return prisma.$transaction(async (tx) => {
    if (!(await operator(tx, sessionId))) return null;
    if (!parsed.success) return { id: null };
    const { by, query } = parsed.data;
    const account = await tx.user.findUnique({
      where:
        by === "email"
          ? { email: query }
          : by === "username"
            ? { username: query }
            : { id: query },
      select: { id: true },
    });
    return { id: account?.id ?? null };
  });
}

export async function accountOverview(sessionId: string, id?: string) {
  if (id !== undefined && !wishlistIdSchema.safeParse(id).success) return null;
  return prisma.$transaction(async (tx) => {
    const reviewer = await operator(tx, sessionId);
    if (!reviewer) return null;
    const person = id
      ? await tx.user.findUnique({
          where: { id },
          select: {
            id: true,
            username: true,
            createdAt: true,
            emailVerified: true,
            suspendedByReport: true,
          },
        })
      : null;
    return { person, self: reviewer === id };
  });
}

export async function moderationStats(sessionId: string) {
  return prisma.$transaction(
    async (tx) => {
      if (!(await operator(tx, sessionId))) return null;
      const open = { resolvedAt: null };
      const pending = await tx.contentReport.count({ where: open });
      const urgent = await tx.contentReport.count({
        where: { ...open, urgent: true },
      });
      const overdue = await tx.contentReport.count({
        where: { ...open, createdAt: { lte: new Date(Date.now() - 86400000) } },
      });
      const reviewed = await tx.contentReport.count({
        where: { kind: { not: "account" }, resolvedAt: { not: null } },
      });
      const suspended = await tx.user.count({
        where: { suspendedByReport: { not: null } },
      });
      const blocks = await tx.accountBlock.count();
      return { pending, urgent, overdue, reviewed, suspended, blocks };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

const suspension = z.strictObject({
  id: wishlistIdSchema,
  username: usernameSchema,
  reason: reportInput.shape.reason,
  confirm: z.literal("yes"),
  receipt: z.uuid(),
});

export async function suspendAccount(sessionId: string, input: unknown) {
  const parsed = suspension.safeParse(input);
  if (!parsed.success) return "invalid";
  const { id, username, reason, receipt } = parsed.data;
  if (!(await operator(prisma, sessionId))) return "denied";
  return prisma.$transaction(async (tx) => {
    const reviewer = await lockOperator(tx, sessionId);
    if (!reviewer || id === reviewer) return "denied";
    await lockUser(tx, id);
    const user = await tx.user.findFirst({
      where: { id, username, suspendedByReport: null },
      select: { id: true },
    });
    if (
      !user ||
      (await tx.contentReport.findUnique({
        where: { id: receipt },
        select: { id: true },
      }))
    )
      return "stale";
    const now = new Date();
    // Only the operator can create an account decision. It never enters the
    // incoming queue, contributes to report counts or resets the profile.
    await tx.contentReport.create({
      data: {
        id: receipt,
        kind: "account",
        targetId: id,
        reason,
        note: "",
        reviewerId: reviewer,
        decision: "suspend",
        resolvedAt: now,
        createdAt: now,
      },
    });
    await suspendSignIn(tx, id, receipt, now);
    return "saved";
  });
}
