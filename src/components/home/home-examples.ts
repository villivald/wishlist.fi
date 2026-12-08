import type { TextKey } from "@/i18n/translator";

export const homeExamples = [
  {
    title: "A book for a rainy day",
    note: "Lend me a book you’ve loved.",
    image: "/illustrations/archive/peto-books.webp",
  },
  {
    title: "Coffee, just the two of us",
    note: "Let’s go for a walk and stop for coffee along the way.",
    image: "/illustrations/archive/causey-cup-and-saucer.webp",
  },
  {
    title: "Flowers for the kitchen table",
    note: "Even a couple of tulips would brighten my morning.",
    image: "/illustrations/archive/wirt-tulips.webp",
  },
] as const satisfies readonly {
  title: TextKey;
  note: TextKey;
  image: string;
}[];
