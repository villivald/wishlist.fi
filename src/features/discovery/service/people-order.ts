import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { pageSize } from "@/utils/pagination";

export const peopleOrderedByName = async (
  search: string,
  page: number,
  viewerId: string | null,
  favoritesOnly = false,
) => {
  const schema =
    new URL(process.env.DATABASE_URL!).searchParams.get("schema") ?? "public";

  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) {
    throw new Error("Invalid database schema");
  }

  const users = Prisma.raw(`"${schema}"."User"`);
  const lists = Prisma.raw(`"${schema}"."Wishlist"`);
  const favorites = Prisma.raw(`"${schema}"."FavoritePerson"`);
  const blocks = Prisma.raw(`"${schema}"."AccountBlock"`);
  const visible = viewerId
    ? Prisma.sql`AND NOT EXISTS (
    SELECT 1 FROM ${blocks} AS b
    WHERE (b."blockerId" = ${viewerId} AND b."blockedId" = person."id")
       OR (b."blockedId" = ${viewerId} AND b."blockerId" = person."id")
  )`
    : Prisma.empty;
  const saved = favoritesOnly
    ? Prisma.sql`AND EXISTS (
    SELECT 1 FROM ${favorites} AS saved
    WHERE saved."personId" = person."id" AND saved."userId" = ${viewerId}
  )`
    : Prisma.empty;
  const pattern = `%${search}%`;

  // Order by the name shown on the card before paginating, including username fallbacks.
  return prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT person."id"
    FROM ${users} AS person
    WHERE person."emailVerified" = true
      AND EXISTS (
        SELECT 1 FROM ${lists} AS list
        WHERE list."ownerId" = person."id"
          AND list."publication" = 'PUBLISHED'
          AND list."visibility" = 'PUBLIC'
          AND list."archivedAt" IS NULL
      )
      AND (person."name" ILIKE ${pattern} OR person."username" ILIKE ${pattern})
    ${visible}
    ${saved}
    ORDER BY LOWER(COALESCE(person."name", person."username")), person."username"
    LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}
  `);
};
