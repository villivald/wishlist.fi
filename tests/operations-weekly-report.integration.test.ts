import { afterAll, expect, it } from "vitest";
import {
  readWeeklyReport,
  renderWeeklyReport,
} from "@/features/operations/service/weekly-report";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/utils/crypto";
import { assertTestDatabase } from "../e2e/environment";
import { resetFixtures } from "../e2e/seed";

assertTestDatabase(process.env);
afterAll(() => prisma.$disconnect());

it("reports private aggregate counts for two weeks and separates first live payments from renewals", async () => {
  await resetFixtures();

  const start = new Date("2026-03-22T22:00:00Z");
  const end = new Date("2026-03-29T21:00:00Z");
  const earlier = new Date(start.getTime() - 1);
  const scheduledAt = Date.parse("2026-03-30T06:00:00Z");

  await prisma.user.createMany({
    data: [
      { name: "verified", createdAt: start, emailVerified: true },
      { name: "unverified", createdAt: start, emailVerified: false },
      { name: "earlier", createdAt: earlier, emailVerified: true },
      { name: "after", createdAt: end, emailVerified: true },
    ].map(({ name, ...user }) => ({
      ...user,
      id: `e2e-report-${name}`,
      username: `e2e-report-${name}`,
      email: `${name}@private.example.test`,
    })),
  });
  await prisma.$transaction(
    [
      {
        id: "e2e-report-earlier-list",
        ownerId: "e2e-report-earlier",
        createdAt: earlier,
      },
      {
        id: "e2e-report-first-list",
        ownerId: "e2e-report-verified",
        createdAt: start,
      },
      {
        id: "e2e-report-second-list",
        ownerId: "e2e-report-verified",
        createdAt: start,
        archivedAt: end,
      },
      {
        id: "e2e-report-returning-list",
        ownerId: "e2e-report-earlier",
        createdAt: start,
      },
      {
        id: "e2e-report-after-list",
        ownerId: "e2e-report-after",
        createdAt: end,
      },
    ].map(({ ownerId, ...list }) =>
      prisma.wishlist.create({
        data: {
          ...list,
          ownerId,
          title: "Private list title",
          visibility: "PRIVATE",
          memberships: { create: { userId: ownerId, role: "ADMIN" } },
        },
      }),
    ),
  );
  await prisma.wish.createMany({
    data: [
      { id: "e2e-report-wish", createdAt: start },
      { id: "e2e-report-wish-earlier", createdAt: earlier },
      { id: "e2e-report-wish-after", createdAt: end },
    ].map((wish) => ({
      ...wish,
      title: "Private wish title",
      wishlistId: "e2e-report-first-list",
    })),
  });
  await prisma.reservation.create({
    data: {
      userId: "e2e-report-earlier",
      wishId: "e2e-report-wish",
      createdAt: start,
      endedAt: end,
    },
  });
  await prisma.invitation.create({
    data: {
      email: "private@example.test",
      role: "MEMBER",
      wishlistId: "e2e-report-first-list",
      inviterId: "e2e-report-verified",
      createdAt: earlier,
      acceptedAt: start,
      expiresAt: end,
    },
  });
  await prisma.promoCode.create({
    data: {
      label: "e2e-report-promo",
      codeHash: hashToken("fixture-weekly-report"),
      durationDays: 30,
      maxRedemptions: 1,
      createdAt: earlier,
      expiresAt: end,
      redemptions: {
        create: { userId: "e2e-report-earlier", createdAt: start },
      },
    },
  });
  await prisma.billingAccount.create({
    data: {
      userId: "e2e-report-verified",
      environment: "live",
      subscriptions: {
        create: [
          { id: "new", payments: [{ startsAt: start }] },
          {
            id: "renewal",
            payments: [{ startsAt: earlier }, { startsAt: start }],
          },
          { id: "refunded", payments: [{ startsAt: start, refunded: true }] },
        ].map(({ id, payments }) => ({
          id: `e2e-report-${id}`,
          customerId: "fixture-weekly-report",
          interval: "month",
          status: "active",
          updatedAt: end,
          payments: {
            create: payments.map((payment, index) => ({
              ...payment,
              id: `e2e-report-${id}-${index}`,
              expiresAt: end,
            })),
          },
        })),
      },
    },
  });
  await prisma.billingAccount.create({
    data: {
      userId: "e2e-report-verified",
      environment: "sandbox",
      subscriptions: {
        create: {
          id: "e2e-report-sandbox",
          customerId: "fixture-weekly-report",
          interval: "month",
          status: "active",
          updatedAt: end,
          payments: {
            create: {
              id: "fixture-sandbox-payment",
              startsAt: start,
              expiresAt: end,
            },
          },
        },
      },
    },
  });
  await prisma.accountEmail.create({
    data: {
      userId: "e2e-report-verified",
      key: "e2e-report-failed-email",
      recipient: "private@example.test",
      sender: "support@example.test",
      subject: "Private message subject",
      html: "<p>Private message body</p>",
      text: "Private message body",
      deliveryFailedAt: end,
    },
  });

  const report = await readWeeklyReport(scheduledAt);
  expect(report).toMatchObject({
    week: "2026-03-23",
    current: { users: 2, wishlists: 3, wishes: 1 },
    previous: { users: 1, wishlists: 1, wishes: 1 },
    verifiedUsers: 1,
    newUsersWithWishlist: 1,
    acceptedInvitations: 1,
    reservations: 1,
    paidSubscriptions: 1,
    promoRedemptions: 1,
  });
  const { html, text } = renderWeeklyReport(report, scheduledAt);
  expect(text).toContain("New wishes: 1 (previous week: 1)");
  expect(text).toContain(
    "New users who own a wishlist created that week: 1 of 2",
  );
  expect(text).toContain("New paid Premium subscriptions: 1");
  expect(text).toContain("Needs attention at report time");
  expect(text).toContain("Failed account emails:");
  expect(html).toContain('<th scope="row"');
  expect(`${text}${html}`).not.toMatch(
    /e2e-report|private.*example\.test|Private (list|wish|message) /i,
  );
});
