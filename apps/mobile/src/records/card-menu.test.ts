import { expect, it, vi } from "vitest";
import { cardMenu } from "./card-menu";
import { cardMenuReader, cardPress } from "./card-hold";
import { liveWebsite, testWebsite } from "./links";
import { loadRecords } from "./load";

const list = {
  id: "weekend",
  title: "Weekend",
  ownerUsername: "reader",
  theme: "classic" as const,
  image: null,
  access: "PUBLIC" as const,
  reservationsEnabled: true,
  availableWishCount: 1,
  canManage: true,
  description: null,
  favorite: true,
};
const profile = {
  username: "reader",
  name: "Aino",
  image: null,
  description: null,
  favorite: false,
  favoriteRef: "private-ref",
  page: 1,
  hasNextPage: false,
  items: [{ ...list, featured: false }],
};

it("checks the list once without fetching wishes and rejects mismatched records", async () => {
  const get = vi
    .fn()
    .mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json({ ...list, id: "other" }));
  const reader = cardMenuReader({
    records: (target, _signal, locale) => loadRecords(get, target, locale),
    artwork: vi.fn(),
  });
  const read = () =>
    reader.records(
      { kind: "list", listId: list.id, page: 1, from: "browse" },
      new AbortController().signal,
      "fi",
    );
  const data = await read();
  expect(get).toHaveBeenCalledExactlyOnceWith(
    "lists/weekend?lang=fi&from=browse",
  );
  expect(cardMenu(data, liveWebsite, "fi")).toMatchObject({
    favorite: { kind: "list", targetId: list.id, saved: true },
    share: { kind: "list", url: "https://wishlist.fi/fi/lists/weekend" },
  });
  await expect(read()).rejects.toThrow("Unexpected list");
});

it("never creates guest links or offers sharing for a hidden list", () => {
  const menu = (access: "PRIVATE" | "HIDDEN") =>
    cardMenu(
      { kind: "listMenu", list: { ...list, access, favorite: undefined } },
      testWebsite,
      "en",
    );
  expect(menu("PRIVATE")?.share?.url).toBe(`${testWebsite}/en/lists/weekend`);
  expect(menu("PRIVATE")?.favorite).toBeUndefined();
  expect(menu("HIDDEN")?.share).toBeUndefined();
});

it("shares only a public owner filter and keeps the favorite reference private", () => {
  const menu = cardMenu({ kind: "person", profile }, liveWebsite, "en");
  expect(menu?.share).toEqual({
    kind: "person",
    url: "https://wishlist.fi/en/browse?view=lists&owner=reader",
  });
  expect(menu?.favorite).toEqual({
    kind: "person",
    targetId: "reader",
    profileRef: profile.favoriteRef,
    saved: false,
  });
  const empty = cardMenu(
    {
      kind: "person",
      profile: { ...profile, items: [], name: null, favoriteRef: undefined },
    },
    liveWebsite,
    "fi",
  );
  expect(empty?.title).toBe("@reader");
  expect(empty?.share).toBeUndefined();
  expect(empty?.favorite).toBeUndefined();
});

it("keeps normal navigation separate from card actions, including in read-only views", () => {
  const open = vi.fn();
  const hold = vi.fn();
  const person = {
    kind: "person",
    username: profile.username,
    page: 1,
  } as const;
  const actions = cardPress({ open }, hold, person);
  actions.quickActions?.("open");
  expect(hold).toHaveBeenCalledExactlyOnceWith("open", person);
  expect(open).not.toHaveBeenCalled();
  actions.onPress();
  expect(open).toHaveBeenCalledExactlyOnceWith(person);
  expect(cardPress({ open }, undefined, person).quickActions).toBeUndefined();
});
