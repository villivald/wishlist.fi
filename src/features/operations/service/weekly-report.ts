import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { readOperationsStatus } from "./status";
import { reportTimeZone, weeklyReportPeriods } from "./weekly-report-period";

const headlineCounts = async (
  tx: Prisma.TransactionClient,
  period: { gte: Date; lt: Date },
) => ({
  users: await tx.user.count({ where: { createdAt: period } }),
  wishlists: await tx.wishlist.count({ where: { createdAt: period } }),
  wishes: await tx.wish.count({ where: { createdAt: period } }),
});

export const readWeeklyReport = async (scheduledAt: number) => {
  const { current, previous, week } = weeklyReportPeriods(scheduledAt);
  const period = { gte: current.from, lt: current.until };
  const counts = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '10s'`;
      return {
        current: await headlineCounts(tx, period),
        previous: await headlineCounts(tx, {
          gte: previous.from,
          lt: previous.until,
        }),
        verifiedUsers: await tx.user.count({
          where: { createdAt: period, emailVerified: true },
        }),
        newUsersWithWishlist: await tx.user.count({
          where: {
            createdAt: period,
            ownedLists: { some: { createdAt: period } },
          },
        }),
        acceptedInvitations: await tx.invitation.count({
          where: { acceptedAt: period },
        }),
        reservations: await tx.reservation.count({
          where: { createdAt: period },
        }),
        paidSubscriptions: await tx.billingSubscription.count({
          where: {
            account: { environment: "live" },
            payments: {
              some: { startsAt: period, refunded: false },
              none: { startsAt: { lt: current.from } },
            },
          },
        }),
        promoRedemptions: await tx.promoRedemption.count({
          where: { createdAt: period },
        }),
      };
    },
    { timeout: 30_000, maxWait: 5_000, isolationLevel: "RepeatableRead" },
  );
  const { attention } = await readOperationsStatus();
  return { ...counts, attention, week };
};

type WeeklyReport = Awaited<ReturnType<typeof readWeeklyReport>>;

const dateRange = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: reportTimeZone,
});
const number = new Intl.NumberFormat("en-GB");
const attentionLabels = {
  overdueAccountEmails: "Overdue account emails",
  failedAccountEmails: "Failed account emails",
  overdueInvitations: "Overdue list invitations",
  failedInvitations: "Failed list invitation deliveries",
  overdueBillingEvents: "Overdue billing events",
  repeatedBillingFailures: "Billing accounts with repeated sync failures",
  overdueDeletedAccountCancellations:
    "Overdue subscription cancellations for deleted accounts",
  overdueDetachedMedia: "Overdue image cleanup",
  mediaWithRepeatedFailures: "Images with repeated cleanup failures",
} satisfies Record<keyof WeeklyReport["attention"], string>;

export const renderWeeklyReport = (
  report: WeeklyReport,
  scheduledAt: number,
) => {
  const { current } = weeklyReportPeriods(scheduledAt);
  const dates = dateRange.formatRange(
    current.from,
    current.until.getTime() - 1,
  );
  const subject = `Wishlist weekly report · ${dates}`;
  const comparison = [
    { label: "New users", key: "users" },
    { label: "New wishlists", key: "wishlists" },
    { label: "New wishes", key: "wishes" },
  ] as const;
  const activity = [
    `New users with a verified email: ${number.format(report.verifiedUsers)} of ${number.format(report.current.users)}`,
    `New users who own a wishlist created that week: ${number.format(report.newUsersWithWishlist)} of ${number.format(report.current.users)}`,
    `List invitations accepted: ${number.format(report.acceptedInvitations)}`,
    `New reservations: ${number.format(report.reservations)}`,
    ...(report.paidSubscriptions || report.promoRedemptions
      ? [
          `New paid Premium subscriptions: ${number.format(report.paidSubscriptions)}`,
          `Promo redemptions: ${number.format(report.promoRedemptions)}`,
        ]
      : []),
  ];
  const attention = Object.entries(attentionLabels).flatMap(([key, label]) => {
    const count = report.attention[key as keyof WeeklyReport["attention"]];
    return count ? [`${label}: ${number.format(count)}`] : [];
  });
  const text = [
    subject,
    "",
    ...comparison.map(
      ({ label, key }) =>
        `${label}: ${number.format(report.current[key])} (previous week: ${number.format(report.previous[key])})`,
    ),
    "",
    ...activity,
    ...(attention.length
      ? ["", "Needs attention at report time", ...attention]
      : []),
  ].join("\n");
  const list = (items: string[]) =>
    `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
  const rows = comparison
    .map(
      ({ label, key }) =>
        `<tr><th scope="row" style="text-align:left;padding:6px 12px 6px 0">${label}</th><td style="padding:6px 12px;text-align:right">${number.format(report.current[key])}</td><td style="padding:6px 12px;text-align:right">${number.format(report.previous[key])}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${subject}</title></head>
<body style="font:16px/1.5 system-ui,sans-serif;margin:20px">
<main style="max-width:560px;margin:0 auto">
<h1 style="font-size:24px">Wishlist weekly report</h1>
<p>${dates}</p>
<table style="border-collapse:collapse;font-size:15px">
<thead><tr><th scope="col" style="text-align:left">Metric</th><th scope="col" style="padding:6px 12px;text-align:right">Reported week</th><th scope="col" style="padding:6px 12px;text-align:right">Previous week</th></tr></thead>
<tbody>${rows}</tbody>
</table>
<h2 style="font-size:18px">Activity</h2>
${list(activity)}
${attention.length ? `<h2 style="font-size:18px">Needs attention at report time</h2>${list(attention)}` : ""}
</main>
</body>
</html>`;
  return { subject, text, html };
};
