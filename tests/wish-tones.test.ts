import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import {
  archivePrint,
  archivePrints,
  createWishTones,
  wishTones,
} from "@/components/cards/wish-tones";

it("keeps each wish's tone across filtering, pagination and single-item views", () => {
  const ids = Array.from({ length: 60 }, (_, i) => "wish-" + i);
  const tones = createWishTones(ids);
  expect(new Set(Object.values(tones))).toEqual(new Set(wishTones));
  for (const id of ids) expect(createWishTones([id])[id]).toEqual(tones[id]);
});

it("keeps colours stable across reloads and sorting without repeating three-column stripes", () => {
  const ids = Array.from(
    { length: 12 },
    (_, index) => `e2e-visual-wish-${index}`,
  );
  const tones = createWishTones(ids);
  expect(createWishTones([...ids].reverse())).toEqual(tones);
  expect(createWishTones(ids)).toEqual(tones);
  expect(
    ids.slice(3).every((id, index) => tones[id] === tones[ids[index]]),
  ).toBe(false);
});

it("keeps local list artwork distinct from wish artwork and independent of language or order", () => {
  const titles = Array.from({ length: 80 }, (_, index) => "Toive " + index);
  const lists = new Set(titles.map((title) => archivePrint("list", title)));
  const wishes = new Set(titles.map((title) => archivePrint("wish", title)));
  expect(lists).toEqual(new Set(["citrus", "flowers", "tulips"]));
  expect(wishes).toEqual(new Set(["leaves", "abstract"]));
  for (const name of [...lists, ...wishes]) {
    expect(
      existsSync("public/illustrations/archive/" + archivePrints[name]),
    ).toBe(true);
  }
});
