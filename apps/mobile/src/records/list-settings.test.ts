import { expect, it } from "vitest";
import {
  changed,
  compareList,
  draftFor,
  keepEdits,
  saveFields,
  needsReview,
  requiresPremium,
} from "./list-settings";
import { wishTotals } from "./list-summary";

const list = {
  id: "spring",
  title: "Spring",
  description: null,
  access: "PRIVATE",
  visibility: "PRIVATE",
  image: null,
  theme: "classic",
  reservationsEnabled: true,
  premiumActive: false,
  version: "a".repeat(64),
} as const;

it("distinguishes confirmed, missing and conflicting saves without repeating a write", () => {
  const initial = draftFor(list);
  expect(changed(initial)).toBe(false);
  const draft = { ...initial, title: "Autumn" };
  expect(changed(draft)).toBe(true);
  expect(compareList(saveFields(draft), list, list)).toBe("original");
  const saved = { ...list, version: "b".repeat(64), title: draft.title };
  expect(compareList(saveFields(draft), list, saved)).toBe("saved");
  expect(
    compareList(saveFields(draft), list, { ...saved, access: "PUBLIC" }),
  ).toBe("conflict");
  expect(
    compareList(saveFields(draft), list, { ...saved, description: "New" }),
  ).toBe("conflict");
  expect(keepEdits(draft, { ...list, description: "New" })).toEqual({
    ...draft,
    description: "New",
    base: { ...list, description: "New" },
  });
});

it("keeps an intentional clear when another admin edits the title", () => {
  const draft = {
    ...draftFor({ ...list, description: "Old" }),
    description: "",
  };
  const latest = {
    ...list,
    title: "Winter",
    version: "c".repeat(64),
    description: "Tea",
    access: "HIDDEN",
  } as const;
  expect(compareList(saveFields(draft), draft.base, latest)).toBe("conflict");
  const merged = keepEdits(draft, latest);
  expect(merged).toEqual({ ...draftFor(latest), description: "" });
  expect(
    compareList(saveFields(merged), latest, { ...latest, description: null }),
  ).toBe("saved");
});

it("keeps counts with their labels in both languages and omits empty reservation totals", () => {
  const counts = {
    availableWishCount: 0,
    reservedWishCount: 2,
    reservationsEnabled: false,
  };
  expect(wishTotals(counts, "en")).toBe("2\u00a0reserved, Reservations off");
  expect(
    wishTotals(
      { ...counts, access: "HIDDEN", reservationsEnabled: true },
      "en",
    ),
  ).toBe("2\u00a0reserved, Reservations off");
  expect(wishTotals(counts, "fi", false)).toBe("2\u00a0varattuna");
  expect(wishTotals({ ...counts, reservedWishCount: 0 }, "fi")).toBe(
    "Varaukset pois",
  );
  expect(
    wishTotals({ availableWishCount: 1, reservationsEnabled: true }, "en"),
  ).toBe("1\u00a0available");
});

it("requires review for audience changes and pausing, and keeps previously paid settings available", () => {
  const original = draftFor({ ...list, theme: "cosmic", access: "HIDDEN" });
  expect(needsReview(original)).toBe(false);
  expect(needsReview({ ...original, reservationsEnabled: false })).toBe(true);
  expect(needsReview({ ...original, access: "PRIVATE" })).toBe(true);
  expect(requiresPremium({ ...original, access: "PRIVATE" })).toBe(false);
  expect(requiresPremium({ ...original, theme: "classic" })).toBe(false);
  expect(requiresPremium({ ...original, theme: "birthday" })).toBe(true);
  expect(
    requiresPremium({
      ...original,
      base: { ...list, visibility: "PUBLIC" },
      access: "PRIVATE",
    }),
  ).toBe(true);
});
