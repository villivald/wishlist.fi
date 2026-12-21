import { config } from "dotenv";
import { buffer } from "node:stream/consumers";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";

// Local review only. Never fetch hosted objects or print user content.
const args = process.argv.slice(2);
if (args.some((arg) => !["--test", "--index"].includes(arg)))
  throw new Error("Use --test and/or --index only.");
if (args.includes("--test")) {
  Object.assign(process.env, testEnvironment);
  assertTestDatabase(process.env);
} else {
  config({ path: [".env.local", ".env"], quiet: true });
  for (const value of [process.env.DATABASE_URL, process.env.DIRECT_URL]) {
    const url = new URL(value ?? "");
    if (
      url.protocol !== "postgresql:" ||
      url.hostname !== "127.0.0.1" ||
      url.port !== "55432" ||
      url.pathname !== "/wishlist_dev" ||
      url.search !== "?schema=public"
    )
      throw new Error("Expected local wishlist_dev, public schema.");
  }
  if (process.env.MEDIA_LOCAL_NAMESPACE === "test")
    throw new Error("Wrong local media directory.");
}
const { mediaStorage, storageProvider } =
  await import("../src/features/media/service/storage");
if (storageProvider() !== "LOCAL") throw new Error("Requires local storage.");
const { prisma } = await import("../src/lib/prisma");
const { imageFields, checkImages, checkPost, PostingError, imageHash } =
  await import("../src/features/moderation/service/posting");
const stats = {
  profiles: 0,
  lists: 0,
  wishes: 0,
  photos: 0,
  unreadable: 0,
  hostedSkipped: 0,
  mismatch: 0,
  unindexed: 0,
  indexed: 0,
  text_rejected: 0,
  link_rejected: 0,
  image_rejected: 0,
};
const take = 100;
async function scan<T extends { id: string }>(
  load: (where: { id?: { gt: string } }) => Promise<T[]>,
  check: (item: T) => Promise<void> | void,
) {
  let where: { id?: { gt: string } } = {};
  for (;;) {
    const rows = await load(where);
    for (const row of rows) {
      try {
        await check(row);
      } catch (error) {
        if (!(error instanceof PostingError) || error.code === "rules_required")
          throw error;
        stats[error.code]++;
      }
    }
    if (rows.length < take) break;
    where = { id: { gt: rows[rows.length - 1].id } };
  }
}
const orderBy = { id: "asc" } as const;
try {
  await scan(
    (where) =>
      prisma.user.findMany({
        where,
        take,
        orderBy,
        select: { id: true, username: true, name: true, description: true },
      }),
    (profile) => {
      stats.profiles++;
      checkPost(profile);
    },
  );
  const fields = { id: true, title: true, description: true } as const;
  await scan(
    (where) =>
      prisma.wishlist.findMany({ where, take, orderBy, select: fields }),
    (list) => {
      stats.lists++;
      checkPost(list);
    },
  );
  await scan(
    (where) =>
      prisma.wish.findMany({
        where,
        take,
        orderBy,
        select: { ...fields, externalUrl: true },
      }),
    (wish) => {
      stats.wishes++;
      checkPost(wish);
    },
  );
  await scan(
    (where) =>
      prisma.media.findMany({
        where: {
          ...where,
          state: "READY",
          OR: [
            { userId: { not: null } },
            { wishlistId: { not: null } },
            { wishId: { not: null } },
          ],
        },
        take,
        orderBy,
        select: { id: true, provider: true, pathname: true, ...imageFields },
      }),
    async (photo) => {
      stats.photos++;
      if (!photo.storedHash) stats.unindexed++;
      if (photo.provider !== "LOCAL") {
        stats.hostedSkipped++;
        return checkImages(prisma, [photo]);
      }
      const bytes = await mediaStorage.get("LOCAL", photo.pathname);
      if (!bytes) {
        stats.unreadable++;
        return checkImages(prisma, [photo]);
      }
      const storedHash = imageHash(
        bytes instanceof Uint8Array ? Buffer.from(bytes) : await buffer(bytes),
      );
      if (photo.storedHash && photo.storedHash !== storedHash) stats.mismatch++;
      if (!photo.storedHash && args.includes("--index")) {
        const { count } = await prisma.media.updateMany({
          where: {
            id: photo.id,
            state: "READY",
            provider: "LOCAL",
            pathname: photo.pathname,
            storedHash: null,
          },
          data: { storedHash },
        });
        stats.indexed += count;
      }
      await checkImages(prisma, [{ ...photo, storedHash }]);
    },
  );
  console.log(stats);
} finally {
  await prisma.$disconnect();
}
