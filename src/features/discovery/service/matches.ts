import type { Prisma } from "@/generated/prisma/client";
import { publicOwners } from "./access";
import {
  curatedListSettings,
  findCuratedWishlistIdsByCopy,
} from "./curated-lists";
import type { DiscoveryFilters } from "./query";

export const literalSearch = (value: string) =>
  value.replace(/[\\%_]/g, "\\$&");

export const wishOrder = {
  newest: [{ createdAt: "desc" }, { id: "desc" }],
  title: [{ title: "asc" }, { id: "asc" }],
  priority: [
    { priority: { sort: "desc", nulls: "last" } },
    { createdAt: "desc" },
    { id: "desc" },
  ],
  "price-low": [{ priceMinor: "asc" }, { id: "asc" }],
  "price-high": [{ priceMinor: "desc" }, { id: "desc" }],
} satisfies Record<string, Prisma.WishOrderByWithRelationInput[]>;

const contains = (text: string) => ({
  contains: literalSearch(text),
  mode: "insensitive" as const,
});

export function personMatches(q: string): Prisma.UserWhereInput {
  return q ? { OR: [{ name: contains(q) }, { username: contains(q) }] } : {};
}

// Only match a real name when it is on a public profile. The handle is
// already shown on the accessible list or wish.
function ownerMatches(q: string): Prisma.WishlistWhereInput {
  return {
    owner: {
      OR: [
        { username: contains(q.replace(/^@(?=.)/, "")) },
        { ...publicOwners, name: contains(q) },
      ],
    },
  };
}

function listSettings(f: DiscoveryFilters): Prisma.WishlistWhereInput {
  return {
    ...(f.owner ? { owner: { username: f.owner, emailVerified: true } } : {}),
    ...(f.reservable ? { reservationsEnabled: true } : {}),
  };
}

export function listMatches(
  f: DiscoveryFilters,
  includeOwners = true,
): Prisma.WishlistWhereInput {
  const copyMatches = f.q ? findCuratedWishlistIdsByCopy(f.q) : [];
  return {
    ...listSettings(f),
    ...(f.q
      ? {
          OR: [
            { title: contains(f.q) },
            { description: contains(f.q) },
            ...(includeOwners ? [ownerMatches(f.q)] : []),
            ...(copyMatches.length
              ? [{ ...curatedListSettings, id: { in: copyMatches } }]
              : []),
          ],
        }
      : {}),
  };
}

export function wishMatches(
  f: DiscoveryFilters,
  includeOwners = true,
): Prisma.WishWhereInput {
  return {
    ...(f.owner || f.reservable ? { wishlist: listSettings(f) } : {}),
    ...(f.q
      ? {
          OR: [
            { title: contains(f.q) },
            { description: contains(f.q) },
            { wishlist: { title: contains(f.q) } },
            ...(includeOwners ? [{ wishlist: ownerMatches(f.q) }] : []),
          ],
        }
      : {}),
    ...(f.currency ? { currency: f.currency } : {}),
    ...(f.priority ? { priority: { gte: Number(f.priority) } } : {}),
    ...(f.minPrice !== null || f.maxPrice !== null
      ? {
          priceMinor: {
            ...(f.minPrice !== null ? { gte: f.minPrice } : {}),
            ...(f.maxPrice !== null ? { lte: f.maxPrice } : {}),
          },
        }
      : {}),
  };
}
