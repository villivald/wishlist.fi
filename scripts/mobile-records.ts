import { readFile } from "node:fs/promises";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";

// Add only the dedicated local reading examples. Preserve existing test sign-ins,
// Google links and manually created records when the command is repeated.
async function prepare() {
  Object.assign(process.env, testEnvironment);
  assertTestDatabase(process.env);
  const { prisma } = await import("../src/lib/prisma");
  const { replaceImage } = await import("../src/features/media/service/media");
  try {
    const owner = "e2e-owner",
      member = "e2e-member";
    const listId = "e2e-mobile-weekend";
    const wishes = [
      {
        id: "e2e-mobile-books",
        title: "A second-hand book",
        description: "A mystery for a rainy afternoon.",
        priceMinor: 1650,
        priority: 4,
        alt: "Stack of books",
        art: "peto-books",
      },
      {
        id: "e2e-mobile-tulips",
        title: "Tulips",
        description: "A small bunch for the table.",
        priceMinor: 900,
        priority: 3,
        alt: "A vase of tulips",
        art: "wirt-tulips",
      },
      {
        id: "e2e-mobile-coffee",
        title: "Coffee together",
        description: "An afternoon at our favourite café.",
        priceMinor: 0,
        priority: 5,
        alt: "A cup and saucer",
        art: "causey-cup-and-saucer",
      },
    ];
    const users = await prisma.user.count({
      where: {
        emailVerified: true,
        OR: [
          { id: owner, email: "owner@example.test" },
          { id: member, email: "member@example.test" },
        ],
      },
    });
    if (users !== 2)
      throw new Error("Expected both verified local fixture users.");
    const existing = await prisma.wishlist.findUnique({
      where: { id: listId },
      select: { ownerId: true },
    });
    if (existing && existing.ownerId !== owner)
      throw new Error("Unexpected test list owner");
    if (!existing)
      await prisma.wishlist.create({
        data: {
          id: listId,
          ownerId: owner,
          title: "Weekend favourites",
          description: "Little things to enjoy on a slow weekend.",
          memberships: { create: { userId: owner, role: "ADMIN" } },
          wishes: {
            create: wishes.map(
              ({ id, title, description, priceMinor, priority }) => ({
                id,
                title,
                description,
                priority,
                priceMinor,
                currency: "EUR",
                authorId: owner,
                ...(id === "e2e-mobile-tulips"
                  ? { reservations: { create: { userId: member } } }
                  : {}),
              }),
            ),
          },
        },
      });
    for (const { id, art, alt } of wishes) {
      const wish = await prisma.wish.findFirst({
        where: { id, wishlistId: listId, image: null },
        select: { id: true },
      });
      if (wish)
        await replaceImage(
          owner,
          { kind: "wish", wishId: id, listId },
          alt,
          await readFile(`public/illustrations/archive/${art}.webp`),
        );
    }
    console.log(
      "Weekend favourites is ready in wishlist_test. Sign in as owner for lists or member for reservations.",
    );
  } finally {
    await prisma.$disconnect();
  }
}
void prepare();
