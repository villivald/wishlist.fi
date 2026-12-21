import { z } from "zod";
import { lockUser } from "@/features/auth/service/security";
import { lockWishlist } from "@/features/wishlist/service/lock";
import { wishlistIdSchema } from "@/features/wishlist/service/schemas";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { generateRandomToken } from "@/utils/crypto";
import { reportInput, type ReportTarget } from "../report";
import { lockOperator, operator, suspendSignIn } from "./operator";
import { readSubject, type ReviewSubject } from "./subject";

export const decisionSchema = z.enum([
  "dismiss",
  "archive",
  "deleteWish",
  "detach",
  "blockImage",
  "resetProfile",
  "revoke",
  "suspend",
  "release",
]);
export type Decision = z.infer<typeof decisionSchema>;
const reviewInput = z.strictObject({
  id: wishlistIdSchema,
  decision: decisionSchema,
  confirm: z.literal("yes"),
});

export const pageSize = 12;
export async function reviewQueue(
  sessionId: string,
  history: boolean,
  page: number,
) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return null;
  return prisma.$transaction(async (tx) => {
    const reviewer = await operator(tx, sessionId);
    if (!reviewer) return null;
    const where = { resolvedAt: history ? { not: null } : null };
    const items = await tx.contentReport.findMany({
      where,
      orderBy: history
        ? [{ resolvedAt: "desc" }, { id: "desc" }]
        : [{ urgent: "desc" }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        kind: true,
        reason: true,
        urgent: true,
        createdAt: true,
        resolvedAt: true,
        decision: true,
        releasedAt: true,
      },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const total = await tx.contentReport.count({ where });
    const overdue = await tx.contentReport.count({
      where: {
        resolvedAt: null,
        createdAt: { lte: new Date(Date.now() - 86400000) },
      },
    });
    return { items, total, overdue };
  });
}

async function choices(
  tx: Prisma.TransactionClient,
  targetId: string,
  kind: ReportTarget["kind"],
  subject: ReviewSubject,
  reviewer: string,
): Promise<Decision[]> {
  switch (kind) {
    case "profile":
      return subject.profileId === reviewer ? [] : ["resetProfile", "suspend"];
    case "list":
      return ["archive"];
    case "wish":
      return ["deleteWish"];
    case "image":
      return (await tx.media.findFirst({
        where: { id: targetId, storedHash: { not: null } },
        select: { id: true },
      }))
        ? ["detach", "blockImage"]
        : ["detach"];
    case "groupInvitation":
    case "invitation":
      return subject.senderId === reviewer ? ["revoke"] : ["revoke", "suspend"];
  }
}

async function currentSubject(
  tx: Prisma.TransactionClient,
  report: { kind: string; targetId: string; targetVersion: string | null },
) {
  const kind = reportInput.shape.kind.safeParse(report.kind);
  if (!kind.success || !report.targetVersion) return null;
  const subject = await readSubject(tx, {
    kind: kind.data,
    targetId: report.targetId,
  });
  return subject?.version === report.targetVersion
    ? { ...subject, kind: kind.data }
    : null;
}

export async function reviewDetail(sessionId: string, id: string) {
  if (!wishlistIdSchema.safeParse(id).success) return null;
  return prisma.$transaction(async (tx) => {
    const reviewer = await operator(tx, sessionId);
    if (!reviewer) return null;
    const report = await tx.contentReport.findUnique({ where: { id } });
    if (!report) return null;
    const subject = report.resolvedAt ? null : await currentSubject(tx, report);
    const actions: Decision[] = [];
    const suspension =
      report.resolvedAt && report.decision === "suspend" && !report.releasedAt
        ? await tx.user.findUnique({
            where: { suspendedByReport: id },
            select: { id: true },
          })
        : null;
    if (!report.resolvedAt) {
      actions.push("dismiss");
      if (subject)
        actions.push(
          ...(await choices(
            tx,
            report.targetId,
            subject.kind,
            subject,
            reviewer,
          )),
        );
    } else if (suspension) actions.push("release");
    return {
      id,
      suspendedAccountId: suspension?.id,
      managedAccountId: report.kind === "account" ? report.targetId : undefined,
      createdAt: report.createdAt,
      kind: report.kind,
      reason: report.reason,
      note: report.note,
      resolvedAt: report.resolvedAt,
      decision: report.decision,
      releasedAt: report.releasedAt,
      actions,
      subject: subject && {
        title: subject.title,
        text: subject.text,
        link: subject.link,
        photo: subject.photo,
      },
    };
  });
}

// Never accept a raw media ID from the reviewer.
export async function reviewPhoto(sessionId: string, id: string) {
  const review = await reviewDetail(sessionId, id);
  const photo = review?.subject?.photo;
  if (!photo) return null;
  return prisma.media.findFirst({
    where: { id: photo.id, state: "READY" },
    select: { id: true, pathname: true, provider: true, variantWidths: true },
  });
}

async function applyDecision(
  tx: Prisma.TransactionClient,
  decision: Decision,
  targetId: string,
  subject: ReviewSubject & { kind: ReportTarget["kind"] },
  reportId: string,
  now: Date,
) {
  const detach = {
    userId: null,
    wishlistId: null,
    wishId: null,
    cleanupAfter: now,
  };
  switch (decision) {
    case "archive":
      await tx.wishlist.update({
        where: { id: targetId },
        data: { archivedAt: now },
      });
      break;
    case "deleteWish":
      await tx.wish.delete({ where: { id: targetId } });
      break;
    case "blockImage":
    case "detach":
      if (decision === "blockImage") {
        const image = await tx.media.findUniqueOrThrow({
          where: { id: targetId },
          select: { storedHash: true, uploadHash: true },
        });
        if (!image.storedHash) throw new Error("Missing image fingerprint");
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(8108, 2)::text`;
        await tx.restrictedImage.createMany({
          data: [
            image.storedHash,
            ...(image.uploadHash ? [image.uploadHash] : []),
          ].map((hash) => ({ hash })),
          skipDuplicates: true,
        });
      }
      await tx.media.update({ where: { id: targetId }, data: detach });
      break;
    case "revoke":
      if (subject.kind === "invitation")
        await tx.invitation.update({
          where: { id: targetId },
          data: { revokedAt: now },
        });
      else
        await tx.reservationParticipant.update({
          where: { id: targetId },
          data: { status: "REVOKED" },
        });
      break;
    case "suspend":
    case "resetProfile": {
      const userId = subject.profileId ?? subject.senderId;
      if (!userId) throw new Error("Missing moderation target");
      if (decision === "suspend") {
        await suspendSignIn(tx, userId, reportId, now);
      }
      if (subject.kind === "profile") {
        await tx.media.updateMany({ where: { userId }, data: detach });
        await tx.user.update({
          where: { id: userId },
          data: {
            name: null,
            description: null,
            username: "wish-" + generateRandomToken().slice(0, 16),
          },
        });
      }
      break;
    }
    default:
      throw new Error("Invalid moderation decision");
  }
}

export async function decideReport(sessionId: string, input: unknown) {
  const parsed = reviewInput.safeParse(input);
  if (!parsed.success) return "invalid";
  const { id, decision } = parsed.data;
  if (!(await operator(prisma, sessionId))) return "denied";
  return prisma.$transaction(async (tx) => {
    const reviewer = await lockOperator(tx, sessionId);
    if (!reviewer) return "denied";
    const report = await tx.contentReport.findUnique({ where: { id } });
    if (!report) return "stale";
    const now = new Date();
    if (decision === "release") {
      if (
        report.decision !== "suspend" ||
        !report.resolvedAt ||
        report.releasedAt
      )
        return "stale";
      const changed = await tx.user.updateMany({
        where: { suspendedByReport: id },
        data: { suspendedByReport: null },
      });
      if (!changed.count) return "stale";
      await tx.contentReport.update({
        where: { id },
        data: { releasedAt: now, releasedBy: reviewer },
      });
      return "saved";
    }
    if (report.resolvedAt) return "stale";
    if (decision !== "dismiss") {
      const initial = await currentSubject(tx, report);
      if (
        !initial ||
        !(
          await choices(tx, report.targetId, initial.kind, initial, reviewer)
        ).includes(decision)
      )
        return "stale";
      const person = initial.profileId ?? initial.senderId;
      if (person) await lockUser(tx, person);
      if (initial.listId) await lockWishlist(tx, initial.listId);
      const subject = await currentSubject(tx, report);
      if (!subject || !(await operator(tx, sessionId))) return "stale";
      if (
        decision === "suspend" &&
        person &&
        (await tx.user.count({
          where: { id: person, suspendedByReport: { not: null } },
        }))
      )
        return "stale";
      await applyDecision(tx, decision, report.targetId, subject, id, now);
    }
    // Retain a decision receipt, not the reporter's free text or identity.
    await tx.contentReport.update({
      where: { id },
      data: {
        reviewerId: reviewer,
        decision,
        resolvedAt: now,
        reporterId: null,
        note: "",
        targetVersion: null,
      },
    });
    return "saved";
  });
}
