import { expect, it, vi } from "vitest";
import { checkPost } from "@/features/moderation/service/posting";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
it.each([
  "Tapa itsesi",
  "I will k\u200bill you",
  "Lähetä salasanasi",
  "buy followers",
  "Free crypto giveaway",
  "Salasanani on 123",
  "javaScript:alert(1)",
  "https://shop.example/ ".repeat(6),
])("rejects unsafe text in any field (%s)", (text) => {
  for (const field of ["username", "name", "title", "alt", "description"])
    expect(() => checkPost({ [field]: text })).toThrow(
      expect.objectContaining({ code: "text_rejected" }),
    );
});
it.each([
  "https://bit.ly/offer",
  "https://shop.example/setup%2eexe",
  "https://shop.example/?next=https%3A%2F%2Fother.example",
  "https://127.0.0.1/a",
  "https://user:pass@shop.example/",
])("checks product and embedded links (%s)", (externalUrl) => {
  for (const input of [{ externalUrl }, { description: "See " + externalUrl }])
    expect(() => checkPost(input)).toThrow(
      expect.objectContaining({ code: "link_rejected" }),
    );
});
it("allows normal product codes, Finnish and English book titles and product links", () => {
  checkPost({
    title: "To Kill a Mockingbird",
    description: "Lasten kirjat – 123456-A789",
    alt: "Punainen kuppi",
    externalUrl: "https://shop.example/mökki?color=red#top",
  });
});
