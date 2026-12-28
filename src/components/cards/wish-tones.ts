export const wishTones = ["butter", "lilac", "sage"] as const;
export type WishTone = (typeof wishTones)[number];

const hashId = (id: string) => {
  let hash = 2166136261;
  for (const character of id)
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
};

export const wishTone = (id: string): WishTone => wishTones[hashId(id) % 3];

// A wish keeps its colour across list, search, favourites and reservation views.
export const createWishTones = (
  ids: readonly string[],
): Record<string, WishTone> =>
  Object.fromEntries(ids.map((id) => [id, wishTone(id)]));

// Use only local, decorative archive prints. A fallback is never an uploaded
// photo, a report target, or a candidate for another list's photo collage.
export const archivePrints = {
  citrus: "hero-bizzarria-citrus.webp",
  flowers: "hero-redon-flowers.webp",
  tulips: "wirt-tulips.webp",
  leaves: "hero-shin-bijutsukai-0089.webp",
  abstract: "hero-childhood-print.webp",
} as const;
export function archivePrint(kind: "list" | "wish", title: string) {
  const covers =
    kind === "list"
      ? (["citrus", "flowers", "tulips"] as const)
      : (["leaves", "abstract"] as const);
  return covers[hashId(title) % covers.length];
}
