import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { imageStoragePaths } from "../src/features/media/variants";
import { postingVersion } from "../src/features/moderation/posting-rules";

Object.assign(process.env, testEnvironment);
assertTestDatabase(process.env);
const { prisma: db } = await import("../src/lib/prisma");
const { replaceImage } = await import("../src/features/media/service/media");
const { mediaStorage } = await import("../src/features/media/service/storage");
const run = randomUUID();
const person = `e2e-reader-${run.slice(0, 8)}`;
const editor = `e2e-editor-${run.slice(0, 8)}`;
const garden = `garden-${run}`;
const picks = [
  ["e2e-ideas-experience", "Kids", "themes/occasion-birthday"],
  ["e2e-ideas-budget", "Home", "archive/hero-shin-bijutsukai-0089"],
  ["e2e-ideas-draft", "Reading", "archive/peto-books"],
] as const;
const photos: string[] = [];
const illustration = (name: string) =>
  readFile(`public/illustrations/${name}.webp`);

// No fixture is reused or overwritten. In particular these configured pick
// IDs can also belong to a separate website test run.
try {
  await db.$transaction(async (tx) => {
    await tx.user.createMany({
      data: [person, editor].map((id) => ({
        id,
        username: id,
        email: `${id}@example.test`,
        emailVerified: true,
        postingRulesVersion: postingVersion,
        postingRulesAcceptedAt: new Date(),
        name: id === person ? "Aino Lehtinen" : "Editorial team",
        description:
          id === person ? "I love growing flowers and sharing books." : null,
      })),
    });
    for (const [id, title] of [
      ...picks,
      [garden, "A little garden"] as const,
    ]) {
      const ownerId = id === garden ? person : editor;
      await tx.wishlist.create({
        data: {
          id,
          title,
          ownerId,
          reservationsEnabled: id === garden,
          description:
            id === picks[1][0]
              ? "For daily routines and the way a room feels."
              : null,
          memberships: { create: { userId: ownerId, role: "ADMIN" } },
          wishes: {
            create: (id === garden
              ? ["Tulips for the kitchen", "Coffee", "A mystery"]
              : ["A day together"]
            ).map((title, i) => ({
              id: `${id}-wish-${i}`,
              title,
              authorId: ownerId,
            })),
          },
        },
      });
    }
  });
  try {
    for (const [listId, title, file] of picks) {
      photos.push(
        (
          await replaceImage(
            editor,
            { kind: "list", listId },
            title,
            await illustration(file),
          )
        ).id,
      );
    }
    for (const [index, name] of [
      "wirt-tulips",
      "causey-cup-and-saucer",
      "peto-books",
    ].entries()) {
      photos.push(
        (
          await replaceImage(
            person,
            { kind: "wish", listId: garden, wishId: `${garden}-wish-${index}` },
            "Garden idea",
            await illustration("archive/" + name),
          )
        ).id,
      );
    }
    photos.push(
      (
        await replaceImage(
          person,
          { kind: "avatar" },
          "Flower study",
          await illustration("archive/hero-redon-flowers"),
        )
      ).id,
    );
    await simulatorCheck(
      run,
      {
        async hideOwner() {
          await db.wishlist.update({
            where: { id: garden, ownerId: person },
            data: { visibility: "PRIVATE" },
          });
        },
        async hidePicks() {
          await db.wishlist.updateMany({
            where: { ownerId: editor },
            data: { visibility: "PRIVATE" },
          });
        },
      },
      "discovery",
    );
    console.log(
      "Public profiles, picks, localized details and access changes passed.",
    );
  } finally {
    const images = await db.media.findMany({
      where: { id: { in: photos }, provider: "LOCAL" },
    });
    await db.$transaction([
      db.media.deleteMany({ where: { id: { in: photos }, provider: "LOCAL" } }),
      db.wishlist.deleteMany({ where: { ownerId: { in: [person, editor] } } }),
      db.user.deleteMany({ where: { id: { in: [person, editor] } } }),
    ]);
    for (const image of images)
      for (const path of imageStoragePaths(image))
        await mediaStorage.delete("LOCAL", path);
  }
} finally {
  await db.$disconnect();
}
