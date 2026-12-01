import { z } from "zod";
import { queueGroupEmailInvitation } from "@/features/reservation/service/group-emails";
import { backgroundEvents } from "@/lib/background-events";
import { inngest } from "@/lib/inngest";
import { deliverAccountEmails } from "../service/delivery";

export const accountEmailMaintenance = inngest.createFunction(
  {
    id: "deliver-account-emails",
    triggers: [
      { event: backgroundEvents.accountEmail },
      { event: backgroundEvents.groupEmailInvitation },
      { cron: "*/15 * * * *" },
    ],
    concurrency: 5,
  },
  async ({ event, step }) => {
    const id =
      event.name === "inngest/scheduled.timer"
        ? undefined
        : z.object({ id: z.string().min(1).max(128) }).parse(event.data).id;
    if (event.name === backgroundEvents.groupEmailInvitation && id) {
      const emailId = await step.run("queue-group-invitation", () =>
        queueGroupEmailInvitation(id),
      );
      if (!emailId) return;
      return step.run("deliver", () => deliverAccountEmails(emailId));
    }
    return step.run("deliver", () => deliverAccountEmails(id));
  },
);
