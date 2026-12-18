import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { phoneTestPaths } from "../apps/mobile/src/records/test-links";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";

// The signed phone accepts just four sample links. Send one reservation
// notice to Mailpit using the signed host, without changing the app server.
const origin = "https://wishlist-sessions-links-66.vercel.app";
const listId = "e2e-mobile-weekend";
const wishId = "e2e-mobile-books";
const ownerId = "e2e-owner";
const recipient = "owner@example.test";

async function check() {
  Object.assign(process.env, testEnvironment, { APP_URL: origin });
  assertTestDatabase(process.env);
  if (process.env.VERCEL || process.env.MAILPIT_URL !== "http://127.0.0.1:8026")
    throw new Error("Run with local mail capture only");
  const { prisma } = await import("../src/lib/prisma");
  const { lockReservationMail, reserveInTransaction } =
    await import("../src/features/reservation/service/reservations");
  const { deliverAccountEmails } =
    await import("../src/features/notifications/service/delivery");
  const { readWish } = await import("../src/features/wish/service/wishes");
  const rival = `link-rival-${randomUUID().slice(0, 12)}`;
  const email = `${rival}@example.test`;
  let created = false;
  try {
    const { id, emailId, link } = await prisma.$transaction(async (tx) => {
      await lockReservationMail(tx);
      const owner = await tx.user.findUniqueOrThrow({
        where: { id: ownerId, email: recipient, emailVerified: true },
        select: { locale: true },
      });
      const path = `/${owner.locale}/lists/${listId}/wishes/${wishId}`;
      if (!phoneTestPaths.includes(path))
        throw new Error("Missing signed test URL");
      await tx.wish.findFirstOrThrow({
        where: {
          id: wishId,
          title: "A second-hand book",
          wishlist: {
            id: listId,
            title: "Weekend favourites",
            ownerId,
            visibility: "PUBLIC",
          },
        },
        select: { id: true },
      });
      await tx.user.create({
        data: { id: rival, username: rival, email, emailVerified: true },
      });
      const reservation = await reserveInTransaction(tx, rival, listId, wishId);
      if (!reservation.emailId) throw new Error("Missing reservation notice");
      const link = origin + path;
      const notice = await tx.accountEmail.findFirstOrThrow({
        where: { id: reservation.emailId, userId: ownerId, recipient },
        select: { html: true, text: true },
      });
      if (
        !notice.html.includes(`href="${link}"`) ||
        !notice.text.includes(link) ||
        [rival, reservation.id, "/reservations/"].some(
          (value) => notice.html.includes(value) || notice.text.includes(value),
        )
      )
        throw new Error("Unexpected reservation notice");
      return { id: reservation.id, emailId: reservation.emailId, link };
    });
    created = true;
    const delivery = await deliverAccountEmails(emailId);
    if (delivery.sent !== 1) throw new Error("Expected one captured notice");
    const verify = async () => {
      const active = await prisma.reservation.findMany({
        where: { wishId, endedAt: null },
        select: { id: true, userId: true },
      });
      if (
        active.length !== 1 ||
        active[0].id !== id ||
        active[0].userId !== rival
      )
        throw new Error("Test reservation changed");
      if (
        (await readWish(listId, wishId, null)) ||
        (await readWish(listId, wishId, "e2e-member"))
      )
        throw new Error(
          "A visitor or another account could read the reserved wish",
        );
      if (!(await readWish(listId, wishId, ownerId))?.isReserved)
        throw new Error("Missing owner view");
    };
    await verify();
    console.log(
      "The owner notice went to Mailpit. The visitor and member have no access.",
      link,
    );
    if (process.argv.includes("--hold")) {
      const input = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      const stop = new AbortController();
      const abort = () => stop.abort();
      input.once("SIGINT", abort);
      process.once("SIGTERM", abort);
      input.once("close", abort);
      const timeout = setTimeout(abort, 600000);
      try {
        await input.question(
          "Press Return after the phone checks (10 minute limit). ",
          { signal: stop.signal },
        );
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError"))
          throw error;
      } finally {
        clearTimeout(timeout);
        process.off("SIGTERM", abort);
        input.close();
      }
    }
    await verify();
  } finally {
    try {
      // Only remove this run's generated account and its cascading reservation.
      if (created)
        await prisma.user.deleteMany({ where: { id: rival, email } });
    } finally {
      await prisma.$disconnect();
    }
  }
}
void check();
