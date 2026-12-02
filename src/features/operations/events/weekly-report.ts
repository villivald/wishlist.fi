import { NonRetriableError } from "inngest";
import { z } from "zod";
import { inngest } from "@/lib/inngest";
import { deliverRenderedEmail, EmailQuotaExceededError } from "@/lib/mail";
import { readWeeklyReport, renderWeeklyReport } from "../service/weekly-report";
import { reportTimeZone } from "../service/weekly-report-period";

const cron = `TZ=${reportTimeZone} 0 9 * * 1`;
const retryWindow = 23 * 60 * 60_000;

const reportRecipient = () => {
  if (process.env.VERCEL_ENV !== "production") return null;
  const configured = process.env.OPERATIONS_WEEKLY_REPORT_EMAIL?.trim();
  if (!configured) return null;
  const recipient = z.email().safeParse(configured);
  if (!recipient.success) {
    throw new NonRetriableError("Configure one valid weekly report address.");
  }
  return recipient.data;
};

export const operationsWeeklyReport = inngest.createFunction(
  {
    id: "operations-weekly-report",
    triggers: [{ cron }],
    concurrency: 1,
    retries: 3,
  },
  async ({ event, step }) => {
    if (event.name !== "inngest/scheduled.timer") return { sent: false };
    const report = await step.run("read-weekly-report", async () => {
      if (!reportRecipient() || Date.now() - event.ts >= retryWindow) {
        return null;
      }
      return readWeeklyReport(event.ts);
    });
    if (!report) return { sent: false };

    return step.run("send-weekly-report", async () => {
      const to = reportRecipient();
      // Keep replays within Resend's idempotency window, measured from the trigger.
      if (!to || Date.now() - event.ts >= retryWindow) return { sent: false };
      try {
        await deliverRenderedEmail(
          { to, ...renderWeeklyReport(report, event.ts) },
          `operations-weekly-report/${report.week}`,
        );
      } catch (error) {
        if (error instanceof EmailQuotaExceededError) {
          return { sent: false, reason: error.reason };
        }
        throw error;
      }
      return { sent: true };
    });
  },
);
