import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { testEnvironment } from "../e2e/environment";
import { simulatorCheck } from "../e2e/mobile-simulator";
import { accounts, testPrisma } from "../e2e/seed";
import { imageStoragePaths } from "../src/features/media/variants";
import { hashPassword } from "../src/features/password/utils/hash-and-verify";

Object.assign(process.env, testEnvironment);
const db = testPrisma();
const reviewPhoto = process.argv.includes("--photo");
const images = new Set<string>();
async function reviewAvatar() {
  const { replaceImage } = await import("../src/features/media/service/media");
  const { prisma } = await import("../src/lib/prisma");
  try {
    await db.premiumGrant.create({
      data: {
        userId: id,
        startsAt: new Date(Date.now() - 1000),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    const start = await replaceImage(
      id,
      { kind: "avatar" },
      "Books",
      await readFile("public/illustrations/archive/peto-books.webp"),
    );
    images.add(start.id);
    const details = () =>
      db.user.findUniqueOrThrow({
        where: { id },
        select: {
          showPremiumBadge: true,
          image: { select: { id: true, alt: true } },
        },
      });
    await simulatorCheck(
      run,
      {
        async preview() {
          assert.deepEqual(await details(), {
            image: { id: start.id, alt: "Books" },
            showPremiumBadge: false,
          });
        },
        async replaced() {
          const saved = await details();
          assert(saved.image && saved.image.id !== start.id);
          images.add(saved.image.id);
          assert.equal(saved.image.alt, "Mountain lake");
          assert.equal(saved.showPremiumBadge, true);
        },
        async removed() {
          assert.deepEqual(await details(), {
            image: null,
            showPremiumBadge: false,
          });
        },
      },
      "avatar",
    );
    console.log(
      "Profile photo, description, Premium badge and removal passed.",
    );
  } finally {
    await prisma.$disconnect();
  }
}
const run = randomUUID();
const id = `profile-${run}`;
const username = `profile${run.slice(0, 8)}`;
const email = `${username}@example.test`;
const original = `e2e-${username}`;
const read = () =>
  db.user.findUniqueOrThrow({
    where: { id },
    select: { name: true, username: true, description: true, email: true },
  });
async function reviewAccount() {
  const device = (
    await readFile(".local/mobile/step-6-2/device", "utf8")
  ).trim();
  const size = (...value: string[]) =>
    execFileSync("xcrun", ["simctl", "ui", device, "content_size", ...value], {
      encoding: "utf8",
    }).trim();
  const initialSize = size();
  assert(initialSize && !["unknown", "unsupported"].includes(initialSize));
  async function maximum() {
    size("accessibility-extra-extra-extra-large");
  }
  async function restore() {
    size(initialSize);
  }
  try {
    await simulatorCheck(
      run,
      {
        largeEntry: maximum,
        normalEntry: restore,
        large: maximum,
        standard: restore,
        async revoke() {
          assert.deepEqual(await read(), {
            name: null,
            username: original,
            description: null,
            email,
          });
          const result = await db.session.deleteMany({
            where: { userId: id, channel: "MOBILE" },
          });
          assert.equal(result.count, 1);
        },
      },
      "account",
    );
    console.log("Account accessibility, draft retention and expiry passed.");
  } finally {
    await restore();
  }
}
try {
  await db.user.create({
    data: {
      id,
      email,
      username: original,
      emailVerified: true,
      passwordHash: await hashPassword(accounts.member.password),
    },
  });
  await db.wishlist.create({
    data: {
      id,
      ownerId: id,
      title: "Weekend reading",
      memberships: { create: { userId: id, role: "ADMIN" } },
    },
  });
  if (process.argv.includes("--account")) await reviewAccount();
  else if (reviewPhoto) await reviewAvatar();
  else {
    await simulatorCheck(
      run,
      {
        async draft() {
          assert.deepEqual(await read(), {
            name: null,
            username: original,
            description: null,
            email,
          });
        },
        async saved() {
          assert.deepEqual(await read(), {
            name: "Aino",
            username,
            description: "Books",
            email,
          });
        },
        async change() {
          await db.user.update({ where: { id }, data: { name: "Salla" } });
        },
      },
      "profile",
    );
    assert.deepEqual(await read(), {
      name: "Salla",
      username,
      description: "Books",
      email,
    });
    console.log(
      "Profile draft, save, rename, stale update and public profile passed.",
    );
  }
} finally {
  try {
    const media = await db.media.findMany({
      where: {
        provider: "LOCAL",
        OR: [{ userId: id }, { id: { in: [...images] } }],
      },
    });
    await db.$transaction([
      db.media.deleteMany({
        where: { id: { in: media.map((item) => item.id) }, provider: "LOCAL" },
      }),
      db.wishlist.deleteMany({ where: { id, ownerId: id } }),
      db.user.deleteMany({ where: { id, email } }),
    ]);
    if (media.length) {
      const { mediaStorage } =
        await import("../src/features/media/service/storage");
      for (const image of media)
        for (const path of imageStoragePaths(image))
          await mediaStorage.delete("LOCAL", path);
    }
  } finally {
    await db.$disconnect();
  }
}
