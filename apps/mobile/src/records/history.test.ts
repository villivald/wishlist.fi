import { expect, it } from "vitest";
import { categoryTarget, navigate, start } from "./history";
import { loadRecords, ownRowsDuringSwitch, screenKey } from "./load";

const list = { kind: "list", listId: "weekend", page: 3 } as const;
const wish = { kind: "wish", listId: list.listId, wishId: "tulips" } as const;
function journey(...actions: Parameters<typeof navigate>[1][]) {
  return actions.reduce(navigate, start());
}

it("commits only a swipe from the still-visible query and uses the same filters as a tap", () => {
  const from = {
    kind: "browse",
    view: "lists",
    page: 3,
    owner: "tea",
    q: "red",
    reservable: "on",
  } as const;
  const before = start(from);
  for (const view of ["wishes", "people"] as const) {
    const target = categoryTarget(from, view);
    const action = { type: "turn", from, target } as const;
    const after = navigate(before, action);
    expect(after.stacks.browse[0]).toBe(target);
    expect(after).toEqual(navigate(before, { type: "view", view }));
    expect(target.page).toBe(1);
    expect(target.q).toBe("red");
    expect(target.owner).toBe(view === "people" ? undefined : "tea");
    const searched = navigate(before, {
      type: "search",
      target: { ...from, q: "blue" },
    });
    expect(navigate(searched, action)).toBe(searched);
    const moved = navigate(before, { type: "select", tab: "favorites" });
    expect(navigate(moved, action)).toBe(moved);
  }
});

it("keeps the language of a public link on its preview until Back", () => {
  const home = start("visitor");
  const target = { ...list, previewLocale: "fi" as const };
  const preview = navigate(home, { type: "arrive", target });
  const paged = navigate(preview, { type: "page", page: 4 });
  expect(paged.stacks.mine.at(-1)).toEqual({ ...target, page: 4 });
  const detail = navigate(paged, { type: "open", target: wish });
  const again = { ...list, previewLocale: "en" as const };
  const reopened = navigate(detail, { type: "arrive", target: again });
  expect(reopened.stacks.mine).toEqual([{ kind: "home" }, again]);
  expect(navigate(reopened, { type: "back", from: again })).toEqual(home);
});
it("updates the shared filter in place without retaining other members’ lists", () => {
  const mine = { kind: "lists", page: 1 } as const;
  const shared = { ...mine, shared: true };
  const pageTwo = { ...shared, page: 2 };
  const card = {
    id: "summer",
    title: "Summer",
    ownerUsername: "test",
    theme: "classic",
    image: null,
    access: "PUBLIC",
    reservationsEnabled: true,
    availableWishCount: 1,
    canManage: true,
  } as const;
  const own = { ...card, previewImages: [] };
  const fromLibrary = { ...card, isOwner: true };
  const joined = { ...card, id: "shared", isOwner: false };
  expect(screenKey(mine)).toBe(screenKey(shared));
  expect(screenKey(pageTwo)).not.toBe(screenKey(mine));
  expect(ownRowsDuringSwitch(shared, mine, [own])).toEqual([own]);
  expect(
    ownRowsDuringSwitch(mine, shared, [joined, { hidden: true }, fromLibrary]),
  ).toEqual([fromLibrary]);
  expect(ownRowsDuringSwitch({ ...shared }, shared, [joined])).toEqual([]);
  expect(ownRowsDuringSwitch(mine, pageTwo, [fromLibrary])).toBeUndefined();
  expect(ownRowsDuringSwitch(mine, mine, [own])).toBeUndefined();
  expect(ownRowsDuringSwitch(list, mine, [own])).toBeUndefined();
});

it("keeps each tab's path and pops only the reselected tab to its existing root", () => {
  const state = journey(
    { type: "open", target: list },
    { type: "open", target: wish },
    { type: "select", tab: "favorites" },
    { type: "view", view: "people" },
    { type: "page", page: 2 },
    {
      type: "open",
      target: { kind: "browse", view: "lists", owner: "aino", page: 1 },
    },
    { type: "select", tab: "mine" },
  );
  expect(state.stacks.mine.at(-1)).toBe(wish);
  const favorites = navigate(state, { type: "select", tab: "favorites" });
  expect(favorites.stacks.favorites.at(-1)).toMatchObject({ owner: "aino" });
  const root = navigate(favorites, { type: "select", tab: "favorites" });
  expect(root.stacks.favorites).toEqual([
    { kind: "favorites", view: "people", page: 2 },
  ]);
  expect(root.stacks.mine).toBe(state.stacks.mine);
  expect(navigate(root, { type: "reset" })).toEqual(start());
});

it("keeps the active category mounted on repeat taps but resets later pages", () => {
  const people = journey(
    { type: "select", tab: "favorites" },
    { type: "view", view: "people" },
  );
  const choose = { type: "view", view: "people" } as const;
  expect(navigate(people, choose)).toBe(people);
  const next = navigate(people, { type: "page", page: 2 });
  expect(navigate(next, choose)).toEqual(people);
});

it("returns from Account, Home and reservation shortcuts to the initiating screens", () => {
  const account = { kind: "account" } as const;
  const home = { kind: "home" } as const;
  const state = journey(
    { type: "select", tab: "browse" },
    { type: "view", view: "wishes" },
    { type: "open", target: home },
    { type: "back", from: home },
    { type: "open", target: wish },
    { type: "open", target: account },
    { type: "back", from: account },
    { type: "back", from: account },
    { type: "select", tab: "reservations", root: true },
  );
  expect(state.selected).toBe("reservations");
  expect(state.stacks.browse).toEqual([
    { kind: "browse", view: "wishes", page: 1 },
    wish,
  ]);
});

it("avoids duplicate saved details and preserves the parent's page", () => {
  const state = journey(
    { type: "open", target: list },
    { type: "saved", target: wish },
    { type: "saved", target: { ...wish } },
    { type: "open", target: { ...list, page: 1 } },
  );
  expect(state.stacks.mine).toEqual([{ kind: "lists", page: 1 }, list]);
  expect(
    navigate(state, { type: "arrive", target: wish }).stacks.mine.at(-1),
  ).toEqual(wish);
});

it("keeps implicit Favorites separate from a chosen empty category and rejects mismatched responses", async () => {
  const paths: string[] = [];
  const get = async (path: string) => {
    paths.push(path);
    return Response.json({
      page: 1,
      items: [],
      view: "people",
      hasNextPage: false,
      counts: { lists: 0, wishes: 0, people: 0 },
    });
  };
  await loadRecords(get, { kind: "favorites", page: 1 });
  await loadRecords(get, { kind: "favorites", view: "people", page: 1 });
  expect(paths).toEqual([
    "collections?source=favorites&page=1",
    "collections?source=favorites&page=1&view=people",
  ]);
  await expect(
    loadRecords(get, { kind: "browse", view: "people", page: 1 }),
  ).rejects.toThrow("Unexpected collection");
  await expect(
    loadRecords(get, { kind: "favorites", view: "lists", page: 1 }),
  ).rejects.toThrow("Unexpected collection");
});

it("dismisses Account and preferences on tab change, retaining the underlying journey", () => {
  const account = { kind: "account" } as const;
  const state = journey(
    { type: "select", tab: "reservations" },
    { type: "open", target: account },
    { type: "select", tab: "favorites" },
    { type: "select", tab: "reservations" },
  );
  expect(state.stacks.reservations).toEqual([
    { kind: "reservations", page: 1 },
  ]);
  const nested = journey(
    { type: "shared", value: true },
    { type: "open", target: list },
    { type: "open", target: account },
    { type: "open", target: { kind: "account", section: "preferences" } },
    { type: "select", tab: "favorites" },
    { type: "select", tab: "mine" },
  );
  expect(nested.stacks.mine).toEqual([
    { kind: "lists", page: 1, shared: true },
    list,
  ]);
});
it("never restores a completed confirmation or turns a direct release into a wish visit", () => {
  const review = {
    ...wish,
    kind: "review",
    action: "cancel",
    reservationId: "one",
  } as const;
  const release = { type: "saved", target: wish } as const;
  expect(
    journey(
      { type: "select", tab: "reservations" },
      { type: "open", target: review },
      release,
    ).stacks.reservations,
  ).toEqual([{ kind: "reservations", page: 1 }]);
  expect(
    journey(
      { type: "open", target: wish },
      { type: "open", target: review },
      release,
    ).stacks.mine,
  ).toEqual([{ kind: "lists", page: 1 }, wish]);
  expect(
    journey(
      { type: "open", target: wish },
      { type: "open", target: review },
      { type: "select", tab: "browse" },
    ).stacks.mine.at(-1),
  ).toEqual(wish);
});

it("returns visitors to their Browse category and Home without opening a private tab", () => {
  const guest = start("visitor");
  const browse = { kind: "browse", page: 2, view: "wishes" } as const;
  const results = navigate(guest, { type: "open", target: browse });
  const detail = navigate(results, { type: "open", target: wish });
  expect(navigate(detail, { type: "back", from: wish })).toEqual(results);
  expect(navigate(detail, { type: "open", target: { kind: "home" } })).toEqual(
    guest,
  );
  expect(start(browse)).toMatchObject({
    selected: "browse",
    stacks: { browse: [browse] },
  });
  const entered = start(wish);
  expect(entered.stacks.mine).toEqual([{ kind: "lists", page: 1 }, wish]);
  expect(navigate(entered, { type: "reset" })).toEqual(start());
});

it("returns to the same owner's profile without pushing another copy", () => {
  const profile = { kind: "person", username: "aino", page: 2 } as const;
  const state = start(profile);
  expect(state.selected).toBe("browse");
  expect(state.stacks.browse).toEqual([
    { kind: "browse", view: "people", page: 1 },
    profile,
  ]);
  const detail = navigate(state, { type: "open", target: list });
  expect(
    navigate(detail, { type: "open", target: { ...profile, page: 1 } }),
  ).toEqual(state);
  expect(
    navigate(detail, {
      type: "open",
      target: { ...profile, username: "elias" },
    }).stacks.browse,
  ).toEqual([...state.stacks.browse, list, { ...profile, username: "elias" }]);
});

it("checks requested profiles, private fields, locale and discovery origin", async () => {
  const target = { kind: "person", username: "aino", page: 2 } as const;
  const profile = {
    username: "aino",
    name: "Aino",
    image: null,
    description: null,
    page: 2,
    hasNextPage: false,
    items: [],
  };
  const paths: string[] = [];
  const get = async (path: string) => {
    paths.push(path);
    return Response.json(profile);
  };
  expect(await loadRecords(get, target, "fi")).toEqual({
    kind: "person",
    profile,
  });
  expect(paths).toEqual(["people?username=aino&page=2&lang=fi"]);
  for (const invalid of [
    { username: "other" },
    { page: 1 },
    { email: "a@example.test" },
  ]) {
    await expect(
      loadRecords(
        async () => Response.json({ ...profile, ...invalid }),
        target,
        "fi",
      ),
    ).rejects.toThrow();
  }
  await expect(
    loadRecords(get, { ...target, username: "../owner" }, "en"),
  ).rejects.toThrow();
  expect(paths).toHaveLength(1);
  await expect(
    loadRecords(get, { ...wish, from: "pick" }, "en"),
  ).rejects.toThrow();
  expect(paths.at(-1)).toBe("lists/weekend/wishes/tulips?lang=en&from=pick");
});
