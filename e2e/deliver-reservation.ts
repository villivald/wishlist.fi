import { assertTestDatabase, testEnvironment } from "./environment";

assertTestDatabase(process.env);
const id = process.argv[2];
if (!id || process.env.MAILPIT_URL !== testEnvironment.MAILPIT_URL)
  throw new Error("Provide a single local test delivery ID and the test inbox");
const { prisma } = await import("../src/lib/prisma");
try {
  await prisma.accountEmail.findFirstOrThrow({
    where: {
      id,
      recipient: { endsWith: "@example.test" },
      key: { startsWith: "wish-reserved/" },
    },
    select: { id: true },
  });
  const { deliverAccountEmails } =
    await import("../src/features/notifications/service/delivery");
  await Promise.all([deliverAccountEmails(id), deliverAccountEmails(id)]);
  await deliverAccountEmails(id);
} finally {
  await prisma.$disconnect();
}
