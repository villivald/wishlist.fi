import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { testPrisma } from "../e2e/seed";

const device = readFileSync(".local/mobile/step-6-2/device", "utf8").trim();
const list = "lists/e2e-mobile-weekend";
const wish = `en/${list}/wishes/e2e-mobile-books`;
function open(path: string) {
  execFileSync("xcrun", [
    "simctl",
    "openurl",
    device,
    `wishlist-dev://view/${path}`,
  ]);
}
// Compare only the synthetic links just copied by XCTest on this simulator.
function copied(path: string) {
  const value = execFileSync("xcrun", ["simctl", "pbpaste", device], {
    encoding: "utf8",
  });
  if (value !== `https://127.0.0.1:3018/${path}`)
    throw new Error("Missing localized fixture link");
}
// Exercise a change during authentication without touching existing reservations.
Object.assign(process.env, testEnvironment);
const db = testPrisma();
const run = randomUUID();
const privateWish = "en/lists/e2e-private-list/wishes/e2e-wish";
const rival = "link-rival-" + run.slice(0, 12);
const listId = "e2e-link-" + run;
const wishId = "notebook-" + run;
try {
  await simulatorCheck(
    run,
    {
      list: async () => open(`fi/${list}`),
      copiedList: async () => copied(`fi/${list}`),
      private: async () => open(privateWish),
      wish: async () => open(wish),
      copiedWish: async () => copied(wish),
      mine: async () => open(`en/${list}/wishes/e2e-mobile-tulips`),
      privateCopy: async () => open(privateWish),
      copiedPrivate: async () => copied(privateWish),
      reopen: async () => open(privateWish),
      race: async () => {
        await db.wishlist.create({
          data: {
            id: listId,
            title: "Test links",
            ownerId: "e2e-owner",
            memberships: { create: { userId: "e2e-owner", role: "ADMIN" } },
            wishes: {
              create: {
                id: wishId,
                authorId: "e2e-owner",
                title: "Shared notebook",
              },
            },
          },
        });
        open(`en/lists/${listId}/wishes/${wishId}`);
      },
      taken: async () => {
        await db.reservation.create({
          data: {
            wish: { connect: { id: wishId } },
            user: {
              create: {
                id: rival,
                username: rival,
                email: `${rival}@example.test`,
                emailVerified: true,
              },
            },
          },
        });
      },
    },
    "links",
  );
  const reservations = await db.reservation.findMany({
    where: { wishId },
    select: { userId: true, endedAt: true },
  });
  if (
    reservations.length !== 1 ||
    reservations[0].userId !== rival ||
    reservations[0].endedAt
  )
    throw new Error("The earlier reservation must remain unchanged");
  console.log(
    "Sharing, private access, explicit reservation and changed availability passed.",
  );
} finally {
  try {
    await db.$transaction([
      db.wishlist.deleteMany({ where: { id: listId, ownerId: "e2e-owner" } }),
      db.user.deleteMany({
        where: { id: rival, email: `${rival}@example.test` },
      }),
    ]);
  } finally {
    await db.$disconnect();
  }
}
