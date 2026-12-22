import { it, expect } from "vitest";
import { wishCommand, type WishReviewData } from "@/mobile-api/v1/wish-actions";
import { navigate, start } from "./history";
import { matchesSave, rebaseWish, type EditCommand } from "./wish-edit";

const fields = {
  title: "Tea",
  price: "0.00",
  currency: "GBP",
  priority: "",
  externalUrl: "",
  description: "Ideas",
  hidden: false,
} as const;
const initial: WishReviewData = {
  fields,
  title: fields.title,
  listId: "list",
  listTitle: "Weekend",
  wishId: "wish",
  version: "a".repeat(64),
  access: "PRIVATE",
  hidden: false,
  fulfilled: false,
  reserved: false,
  image: null,
  destinations: [],
};
it("keeps price and currency together and preserves other admins' edits", () => {
  const edited = { ...fields, price: "2,40", description: "" };
  const latest = { ...fields, currency: "USD", title: "New title" } as const;
  const next = rebaseWish(fields, { fields: edited, remove: true }, latest);
  expect(next.fields).toEqual({ ...edited, title: "New title" });
  expect(next.remove).toBe(true);
});
it("compares the recovered wish without treating an unknown photo as a confirmed upload", () => {
  const edit: EditCommand = {
    ...fields,
    action: "save",
    version: initial.version,
    price: "0,00",
    photoAction: "keep",
    confirmed: false,
  };
  expect(matchesSave(edit, initial, initial)).toBe(true);
  expect(matchesSave({ ...edit, price: "" }, initial, initial)).toBe(false);
  expect(
    matchesSave({ ...edit, photoAction: "replace" }, initial, initial),
  ).toBe(false);
  expect(wishCommand.safeParse({ ...edit, currency: "" }).success).toBe(false);
  expect(wishCommand.safeParse({ ...edit, authorId: "someone" }).success).toBe(
    false,
  );
  expect(
    wishCommand.safeParse({ action: "delete", version: initial.version })
      .success,
  ).toBe(false);
});
it("drops the old wish from other tabs and returns to the destination after a move", () => {
  const source = { kind: "wish", listId: "one", wishId: "wish" } as const;
  const moved = { ...source, listId: "two" };
  const list = { kind: "list", listId: "two", page: 1 } as const;
  let state = navigate(start(source), { type: "select", tab: "favorites" });
  state = navigate(state, { type: "open", target: source });
  state = navigate(state, { type: "afterWish", wishId: "wish", target: moved });
  expect(state.stacks.mine).toHaveLength(1);
  expect(state.stacks.favorites.slice(-2)).toEqual([list, moved]);
  state = navigate(state, { type: "afterWish", wishId: "wish", target: list });
  expect(state.stacks.favorites).toEqual([
    { kind: "favorites", page: 1 },
    list,
  ]);
});
