import { expect, it } from "vitest";
import { pairedCollectionPath } from "@/mobile-api/v1/collection-query";
import { navigate, start } from "./history";
import {
  collectionPath,
  loadRecords,
  screenKey,
  type CollectionTarget,
} from "./load";

const search: CollectionTarget = {
  kind: "browse",
  view: "wishes",
  owner: "aino",
  q: "äiti & 100% #1",
  page: 3,
  priority: "3",
  currency: "EUR",
  min: "0",
  max: "25,50",
  sort: "price-low",
  reservable: "on",
};

it("keeps the input mounted while changing results, page, and category", () => {
  const before = start(search);
  const filtered = navigate(before, {
    type: "search",
    target: { ...search, owner: undefined },
  });
  expect(filtered.stacks.browse[0]).toEqual({
    ...search,
    page: 1,
    owner: undefined,
  });
  const lists = navigate(before, { type: "view", view: "lists" });
  expect(lists.stacks.browse[0]).toEqual({
    kind: "browse",
    view: "lists",
    q: search.q,
    page: 1,
    owner: "aino",
    reservable: "on",
  });
  const people = navigate(lists, { type: "view", view: "people" });
  expect(people.stacks.browse[0]).toEqual({
    kind: "browse",
    view: "people",
    q: search.q,
    page: 1,
  });
  expect(screenKey(search)).toBe(screenKey({ ...search, page: 1, q: "äiti" }));
  const detail = { kind: "wish", listId: "one", wishId: "two" } as const;
  const expanded = navigate(before, { type: "open", target: detail });
  const favorites = navigate(expanded, { type: "select", tab: "favorites" });
  const saved = navigate(favorites, {
    type: "search",
    target: { kind: "favorites", view: "people", page: 1, q: "x" },
  });
  const returned = navigate(saved, { type: "select", tab: "browse" });
  expect(
    navigate(returned, { type: "back", from: detail }).stacks.browse[0],
  ).toBe(search);
  expect(returned.stacks.favorites[0]).toMatchObject({
    q: "x",
    view: "people",
  });
});

it("encodes search text literally on the same restricted route used by the paired phone", () => {
  const path = "/api/v1/" + collectionPath(search, "fi");
  expect(pairedCollectionPath(path)).toBe(true);
  const params = new URL(path, "https://localhost").searchParams;
  expect(params.get("q")).toBe(search.q);
  expect(params.get("min")).toBe("0");
  expect(params.get("max")).toBe("25,50");
  for (const bad of [
    "&q=again",
    "&extra=value",
    "&min=3",
    "#fragment",
    "&%71=duplicate",
  ]) {
    expect(pairedCollectionPath(path + bad)).toBe(false);
  }
  expect(pairedCollectionPath(path.replace("view=wishes", "view=people"))).toBe(
    false,
  );
  expect(pairedCollectionPath(path.replace("collections", "lists"))).toBe(
    false,
  );
});

it("separates owner suggestions and counts from pages, including explicitly empty Favorites", async () => {
  const target = {
    kind: "favorites",
    page: 1,
    view: "wishes",
    q: "aino",
  } as const;
  const get = async (path: string) => {
    expect(pairedCollectionPath("/api/v1/" + path)).toBe(true);
    const mode = new URL(path, "https://localhost/").searchParams.get("mode");
    return Response.json(
      mode === "count" ? { total: 0 } : [{ name: null, username: "aino" }],
    );
  };
  expect(
    await loadRecords(get, { kind: "preview", mode: "count", target }, "fi"),
  ).toEqual({ kind: "count", total: 0 });
  expect(
    await loadRecords(get, { kind: "preview", mode: "owners", target }, "en"),
  ).toEqual({ kind: "owners", owners: [{ name: null, username: "aino" }] });
  await expect(
    loadRecords(async () => Response.json({ total: 1 }), target, "fi"),
  ).rejects.toThrow();
});
