import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";

Object.assign(process.env, testEnvironment);
assertTestDatabase(process.env);
const { prisma: db } = await import("../src/lib/prisma");
const switches = process.argv.includes("--transitions");
const review = switches || process.argv.includes("--review");
async function reviewCategories(run: string) {
  const device = readFileSync(".local/mobile/step-6-2/device", "utf8").trim();
  const ui = ["simctl", "ui", device, "content_size"];
  const original = execFileSync("xcrun", ui, { encoding: "utf8" }).trim();
  if (original !== "large")
    throw new Error("Start the simulator at its default text size.");
  const resize = (size: string) => {
    execFileSync("xcrun", [...ui, size]);
  };
  const checkpoints: Record<string, () => Promise<void>> = {};
  for (const locale of ["en", "fi"]) {
    for (const theme of ["light", "dark"]) {
      checkpoints[`${locale}-${theme}-large`] = async () =>
        resize("accessibility-extra-extra-extra-large");
      checkpoints[`${locale}-${theme}-restore`] = async () => resize(original);
    }
  }
  try {
    await simulatorCheck(run, checkpoints, "categories");
  } finally {
    resize(original);
  }
}
const run = randomUUID();
const person = `reader-${run.slice(0, 8)}`;
const listId = `shelf-${run}`;
// Only bookmarks on this run's disposable records are created. Cascades
// remove them without touching the test owner's other saved items.
try {
  await db.$transaction(async (tx) => {
    await tx.user.create({
      data: {
        id: person,
        email: `${person}@example.test`,
        username: person,
        emailVerified: true,
        name: "Aino Laitinen",
        favoritedBy: { create: { userId: "e2e-owner" } },
      },
    });
    await tx.wishlist.create({
      data: {
        id: listId,
        title: "Reading shelf",
        ownerId: person,
        memberships: { create: { userId: person, role: "ADMIN" } },
        favorites: { create: { userId: "e2e-owner" } },
        wishes: {
          create: Array.from({ length: review ? 2 : 25 }, (_, index) => ({
            id: `${listId}-${index}`,
            authorId: person,
            title: index === 0 ? "Book of maps" : `Book ${index}`,
            currency: "EUR" as const,
            priceMinor: index * 100,
            priority: index === 0 ? 5 : 2,
            favorites: {
              create: {
                userId: "e2e-owner",
                createdAt: new Date(1600000000000 + 1000 * index),
              },
            },
          })),
        },
      },
    });
  });
  try {
    if (switches) {
      await simulatorCheck(
        run,
        {
          ready: async () => {
            console.log("Category check ready");
          },
        },
        "category-switches",
      );
      console.log("Browse and Favorites category switches passed.");
    } else if (review) {
      await reviewCategories(run);
      console.log("Both languages, both themes and both text sizes passed.");
    } else {
      await simulatorCheck(
        run,
        {
          async restrict() {
            await db.wishlist.update({
              where: { id: listId, ownerId: person },
              data: { visibility: "PRIVATE" },
            });
          },
        },
        "search",
      );
      console.log(
        "Search, owner, sorting, page jump, keyboard, Back and access changes passed.",
      );
    }
  } finally {
    await db.$transaction([
      db.wishlist.delete({ where: { id: listId, ownerId: person } }),
      db.user.delete({ where: { id: person } }),
    ]);
  }
} finally {
  await db.$disconnect();
}
