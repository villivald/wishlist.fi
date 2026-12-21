import { createHash } from "node:crypto";
import { publicRemoteUrl } from "@/features/media/service/remote-resource";
import type { Prisma, SessionChannel } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { acceptance, PostingError, postingVersion } from "../posting-rules";

export { PostingError } from "../posting-rules";
const accepted = {
  postingRulesVersion: postingVersion,
  postingRulesAcceptedAt: { not: null },
};
export async function hasAccepted(
  userId: string,
  tx: Prisma.TransactionClient = prisma,
) {
  return !!(await tx.user.findFirst({
    where: {
      id: userId,
      emailVerified: true,
      suspendedByReport: null,
      ...accepted,
    },
    select: { id: true },
  }));
}
export async function acceptRules(
  userId: string,
  sessionId: string,
  channel: SessionChannel,
  input: unknown,
) {
  if (!acceptance.safeParse(input).success) return false;
  const actor = {
    id: userId,
    emailVerified: true,
    suspendedByReport: null,
    sessions: {
      some: { id: sessionId, channel, expiresAt: { gt: new Date() } },
    },
  };
  const result = await prisma.user.updateMany({
    where: {
      ...actor,
      OR: [
        { postingRulesVersion: null },
        { postingRulesVersion: { lt: postingVersion } },
      ],
    },
    data: {
      postingRulesVersion: postingVersion,
      postingRulesAcceptedAt: new Date(),
    },
  });
  // Replaying the same acceptance must not change its timestamp or downgrade it.
  return (
    result.count === 1 ||
    !!(await prisma.user.findFirst({
      where: { ...actor, ...accepted },
      select: { id: true },
    }))
  );
}
export async function requireAcceptance(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  if (!(await hasAccepted(userId, tx)))
    throw new PostingError("rules_required");
}

export const imageHash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
export const imageFields = {
  alt: true,
  uploadHash: true,
  storedHash: true,
} as const;
type Photo = {
  alt: string;
  uploadHash: string | null;
  storedHash: string | null;
};
export async function checkImages(
  tx: Prisma.TransactionClient,
  photos: Photo[],
) {
  const hashes = new Set<string>();
  for (const photo of photos) {
    checkText(photo.alt);
    if (photo.uploadHash) hashes.add(photo.uploadHash);
    if (photo.storedHash) hashes.add(photo.storedHash);
  }
  if (
    hashes.size &&
    (await tx.restrictedImage.findFirst({
      where: { hash: { in: [...hashes] } },
      select: { hash: true },
    }))
  )
    throw new PostingError("image_rejected");
}
export async function checkExistingWish(
  tx: Prisma.TransactionClient,
  userId: string,
  id: string,
) {
  const wish = await tx.wish.findUniqueOrThrow({
    where: { id },
    select: {
      title: true,
      description: true,
      externalUrl: true,
      image: { select: imageFields },
    },
  });
  await checkPosting(tx, userId, wish);
  if (wish.image) await checkImages(tx, [wish.image]);
}
// Publishing a public list also exposes its owner's profile in People.
export async function checkPublicProfile(
  tx: Prisma.TransactionClient,
  ownerId: string | null,
) {
  if (!ownerId) return;
  const owner = await tx.user.findUniqueOrThrow({
    where: { id: ownerId },
    select: {
      name: true,
      username: true,
      description: true,
      image: { select: imageFields },
    },
  });
  checkPost(owner);
  if (owner.image) await checkImages(tx, [owner.image]);
}

// Called under the parent lock when an existing list gains an audience.
// Limit the fields and batch sizes even on large collections.
export async function checkPublication(
  tx: Prisma.TransactionClient,
  userId: string,
  id: string,
  visibility: "PUBLIC" | "PRIVATE",
) {
  const list = await tx.wishlist.findUniqueOrThrow({
    where: { id },
    select: {
      ownerId: true,
      title: true,
      description: true,
      image: { select: imageFields },
    },
  });
  await checkPosting(tx, userId, list);
  if (visibility === "PUBLIC") await checkPublicProfile(tx, list.ownerId);
  if (list.image) await checkImages(tx, [list.image]);
  let after: string | undefined;
  for (;;) {
    const wishes: (Post & { id: string; image: Photo | null })[] =
      await tx.wish.findMany({
        where: {
          wishlistId: id,
          hidden: false,
          fulfilledAt: null,
          ...(after && { id: { gt: after } }),
        },
        select: {
          id: true,
          title: true,
          description: true,
          externalUrl: true,
          image: { select: imageFields },
        },
        orderBy: { id: "asc" },
        take: 100,
      });
    for (const wish of wishes) checkPost(wish);
    await checkImages(
      tx,
      wishes.flatMap((wish) => (wish.image ? [wish.image] : [])),
    );
    if (wishes.length < 100) return;
    after = wishes[wishes.length - 1].id;
  }
}
type Post = {
  title?: string;
  name?: string | null;
  username?: string;
  description?: string | null;
  externalUrl?: string | null;
  alt?: string;
};
export function checkLink(value: string) {
  try {
    const url = publicRemoteUrl(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (
      /(?:^|\.)(?:localhost|local|internal|onion|bit\.ly|tinyurl\.com|is\.gd|t\.co|cutt\.ly)$/.test(
        host,
      ) ||
      /\.(?:exe|scr|bat|cmd|msi|apk|dmg|ps1)$/i.test(
        decodeURIComponent(url.pathname),
      ) ||
      [...url.searchParams].some(
        ([name, target]) =>
          /^(?:url|redirect|redirect_uri|target|destination|next)$/i.test(
            name,
          ) && /^(?:https?:)?\/\//i.test(target),
      )
    )
      throw new PostingError("link_rejected");
  } catch {
    throw new PostingError("link_rejected");
  }
}
function hasPersonalIdentityCode(text: string) {
  for (const match of text.matchAll(
    /\b(\d{2})(\d{2})(\d{2})([-+abcdefyxwvu])(\d{3})([0-9a-y])\b/g,
  )) {
    const [, day, month, year, marker, serial, checksum] = match;
    const century =
      marker === "+" ? 1800 : "-yxwvu".includes(marker) ? 1900 : 2000;
    const date = new Date(
      Date.UTC(century + Number(year), Number(month) - 1, Number(day)),
    );
    if (
      date.getUTCMonth() === Number(month) - 1 &&
      date.getUTCDate() === Number(day) &&
      "0123456789abcdefhjklmnprstuvwxy"[
        Number(day + month + year + serial) % 31
      ] === checksum
    )
      return true;
  }
  return false;
}
export function checkText(value: string) {
  const text = value
    .normalize("NFKC")
    .replace(/[\p{Cf}]/gu, "")
    .toLowerCase();
  const words = text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const compact = words.replaceAll(" ", "");
  if (
    /(?:killyourself|iwillkillyou|gokillyourself|tapaitsesi|tapansinut|tapansut|lapsiporno|childporn|sendmenudes|lähetäalastonkuvia|sendmeyourpassword|lähetäsalasanasi|buyfollowers|ostaseuraajia)/u.test(
      compact,
    ) ||
    /(?:^| )(?:death to all|kill all (?:jews|muslims|immigrants)|kaikki (?:juutalaiset|muslimit|maahanmuuttajat) pitää tappaa|free crypto giveaway|ilmaista kryptovaluuttaa|(?:my|your) (?:password|social security number) is|(?:henkilötunnukseni|salasanani) on)(?: |$)/u.test(
      words,
    ) ||
    hasPersonalIdentityCode(text) ||
    /\b(?:javascript|data|file):\S/i.test(text)
  )
    throw new PostingError("text_rejected");
  const links = text.match(/https?:\/\/[^\s<>"']+/giu) ?? [];
  if (links.length > 5) throw new PostingError("text_rejected");
  for (const link of links) checkLink(link);
}
export function checkPost(post: Post) {
  for (const field of [
    post.username,
    post.name,
    post.title,
    post.description,
    post.alt,
  ])
    if (field) checkText(field);
  if (post.externalUrl) checkLink(post.externalUrl);
}
export async function checkPosting(
  tx: Prisma.TransactionClient,
  userId: string,
  post: Post,
) {
  await requireAcceptance(tx, userId);
  checkPost(post);
}
