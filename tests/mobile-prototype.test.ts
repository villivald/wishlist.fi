import { describe, expect, it } from "vitest";
import {
  catalog,
  defaultFavorite,
  favoriteCounts,
  listSummary,
  newList,
  results,
  selectItem,
  showPicks,
  toggleId,
  upsertList,
  withoutList,
} from "../apps/mobile/src/prototype/library";
import {
  accept,
  canRead,
  changePlan,
  changeUrl,
  confirmReservation,
  copyToLists,
  initialDraft,
  invitation,
  navigate,
  productLink,
  releaseSample,
  reserveSample,
  sampleUrl,
  saveOnce,
  screenKey,
  selectTab,
  start,
  suggestionAllowed,
  validate,
  type Wish,
} from "../apps/mobile/src/prototype/model";

describe("iPhone wishlist prototype", () => {
  it("keeps the same scroll and focus key when returning to the list from a wish", () => {
    const list = start("add");
    const detail = { ...navigate(list, "wish"), selected: -1 };
    expect(screenKey(navigate(detail, "back"))).toBe(screenKey(list));
    expect(screenKey({ ...list, listName: "Books" })).not.toBe(screenKey(list));
    expect(screenKey({ ...detail, selected: -2 })).not.toBe(screenKey(detail));
    expect(screenKey(selectTab(list, "browse"))).not.toBe(screenKey(list));
  });

  it("validates the draft with the shared web schema", () => {
    const base = { ...initialDraft, title: "Mug" };
    expect(validate(initialDraft).success).toBe(false);
    expect(validate({ ...base, price: "12,50" }).data).toMatchObject({
      priceMinor: 1250,
      currency: "EUR",
    });
    expect(validate({ ...base, price: "0" }).data?.priceMinor).toBe(0);
    expect(validate({ ...base, price: "0.001" }).success).toBe(false);
    expect(validate(base).data).toMatchObject({
      priceMinor: null,
      currency: null,
    });
    expect(suggestionAllowed("")).toBe(false);
    expect(suggestionAllowed("https://user:pass@shop.example")).toBe(false);
    expect(suggestionAllowed(sampleUrl)).toBe(true);
  });
  it("keeps a picked photo and drops a suggestion from an old URL", () => {
    const own = {
      ...initialDraft,
      photo: {
        source: "library" as const,
        uri: "file:///chosen.jpg",
        alt: "Tea",
      },
    };
    expect(changeUrl(own, sampleUrl).photo).toEqual(own.photo);
    const fromShop = {
      ...initialDraft,
      externalUrl: sampleUrl,
      photo: { source: "shop" as const, alt: "Mug" },
    };
    expect(changeUrl(fromShop, "").photo).toBeUndefined();
    expect(changeUrl(fromShop, sampleUrl + " ").photo).toEqual(fromShop.photo);
  });
  it("reconciles an interrupted save once and replaces the editor with the detail", () => {
    const wish: Wish = { ...initialDraft, id: 1, title: "Coffee", list: "" };
    const stored = saveOnce([], wish);
    expect(saveOnce(stored, wish)).toEqual([wish]);
    const form = navigate(start("lost"), "editor");
    const result = navigate(form, "wish", true);
    expect(result.stacks.mine).toEqual(["mine", "list", "wish"]);
    expect(navigate(result, "back").stacks.mine).toEqual(["mine", "list"]);
  });
  it("keeps tab history and independent category choices", () => {
    const s = start("add");
    s.categories.browse = "wishes";
    s.categories.favorites = "people";
    const browse = selectTab(s, "browse");
    const back = selectTab(navigate(browse, "public"), "mine");
    expect(back.stacks.mine).toEqual(["mine", "list"]);
    expect(back.stacks.browse).toEqual(["browse", "public"]);
    expect(selectTab(back, "mine").stacks.mine).toEqual(["mine"]);
    expect(back.categories).toEqual({ browse: "wishes", favorites: "people" });
  });
  it("never reserves on login or when another person won", () => {
    expect(start("reserve").signed).toBe(false);
    expect(start("reserve").reserved).toEqual([]);
    expect(confirmReservation("available", false, false)).toBe("available");
    expect(confirmReservation("available", true, true)).toBe("unavailable");
    expect(confirmReservation("unavailable", true, false)).toBe("unavailable");
    expect(confirmReservation("available", true, false)).toBe("mine");
  });
  it("requires a verified account and a valid invitation", () => {
    const sent = { ...invitation, status: "sent" as const };
    expect(accept(sent, false, false)).toEqual(sent);
    const revoked = accept(sent, true, true);
    expect(revoked.status).toBe("revoked");
    expect(accept(revoked, true, false)).toEqual(revoked);
    const member = accept(sent, true, false);
    expect(member.status).toBe("joined");
    expect(canRead(member)).toBe(false);
    expect(canRead({ ...member, role: "admin" })).toBe(true);
    expect(canRead({ ...member, hidden: false })).toBe(true);
    expect(canRead({ ...revoked, role: "admin" })).toBe(false);
  });
  it("keeps confirmed access distinct from payment and renewal", () => {
    expect(changePlan("free", "cancel")).toBe("free");
    const pending = changePlan("free", "delay");
    expect(pending).toBe("pending");
    expect(changePlan(pending, "purchase")).toBe("pending");
    expect(changePlan(pending, "confirmed")).toBe("apple");
    expect(changePlan("apple", "stop")).toBe("ending");
    expect(changePlan("other", "restore")).toBe("other");
    expect(changePlan("other", "switch")).toBe("apple");
    expect(changePlan("paddle", "purchase")).toBe("paddle");
    expect(changePlan("promo", "purchase")).toBe("promo");
  });
});

describe("native sample library", () => {
  const en = (english: string) => english;
  const data = catalog(en, "Flowers", "A bouquet");
  it("keeps list IDs on rename, keeps wishes attached and deletes only the selected list", () => {
    const base = start("start");
    const list = { ...newList("new-1"), title: "Trip" };
    const created = { ...base, ...upsertList(base, list) };
    const wishes = [
      { ...initialDraft, title: "Tea", id: 1, list: list.id },
      { ...initialDraft, title: "Coffee", id: 2, list: "" },
    ];
    const edited = {
      ...created,
      wishes,
      ...upsertList(created, {
        ...list,
        title: "Journey",
        theme: "botanical" as const,
      }),
    };
    expect(edited.owned).toHaveLength(base.owned.length + 1);
    expect(edited.owned[0]).toMatchObject({
      id: "new-1",
      title: "Journey",
      theme: "botanical",
    });
    expect(edited.nextList).toBe(2);
    const removed = withoutList(edited, list.id);
    expect(removed.owned).toEqual(base.owned);
    expect(removed.wishes).toEqual([wishes[1]]);
    expect(removed.stacks.mine).toEqual(["mine"]);
  });
  it("filters by person, price and availability without changing favorites", () => {
    const s = start("start");
    s.categories.browse = "wishes";
    s.filters.browse.wishes = {
      query: "AINO",
      owner: "aino",
      available: false,
      order: "price",
    };
    const ids = () => results(data, s, "browse", "en").map((item) => item.id);
    expect(ids()).toEqual(["picnic", "flowers", "citrus"]);
    s.reserved = ["flowers"];
    s.unavailable = ["picnic"];
    s.filters.browse.wishes.available = true;
    expect(ids()).toEqual(["citrus"]);
    expect(results(data, s, "favorites", "en").map((item) => item.id)).toEqual([
      "garden",
      "kitchen",
    ]);
    s.favorites.wishes = toggleId(s.favorites.wishes, "flowers");
    expect(s.reserved).toEqual(["flowers"]);
    expect(toggleId(s.favorites.wishes, "flowers")).toContain("flowers");
  });
  it("keeps selected public items separate across tabs and searches Finnish content", () => {
    const s = selectTab(start("start"), "browse");
    const browse = { ...s, ...selectItem(s, "wishes", "coffee") };
    const favorites = selectTab(browse, "favorites");
    const selected = {
      ...favorites,
      ...selectItem(favorites, "wishes", "picnic"),
    };
    expect(selected.selection.browse.wishes).toBe("coffee");
    expect(selected.selection.favorites.wishes).toBe("picnic");
    const fi = catalog((_en, fin) => fin, "Kukat", "Kimppu");
    selected.filters.browse.lists.query = "KESÄ";
    expect(
      results(fi, selected, "browse", "fi").map((item) => item.id),
    ).toEqual(["summer", "birthday"]);
  });
});

describe("iPhone review", () => {
  const tr = (en: string) => en;
  const data = catalog(tr, "Tulips", "Early spring");
  it("shows each wish’s priority and price consistently, including an unranked free wish", () => {
    const s = start("start");
    expect(results(data, s, "browse", "en")[0].wishInfo).toBeUndefined();
    s.categories.browse = "wishes";
    s.categories.favorites = "wishes";
    s.choseFavoriteCategory = true;
    s.favorites.wishes = ["flowers", "coffee", "picnic"];
    for (const scope of ["browse", "favorites"] as const) {
      const wishes = results(data, s, scope, "en");
      const summary = (id: string) => wishes.find((w) => w.id === id)?.wishInfo;
      expect(summary("flowers")).toBe("★ 4/5 · 16 €");
      expect(summary("coffee")).toBe("★ 5/5 · 24 €");
      expect(summary("picnic")).toBe("0 €");
    }
  });
  it("keeps editorial lists separate on landing, searchable and excluded from reservable lists", () => {
    const s = start("start");
    const ids = () => results(data, s, "browse", "en").map((item) => item.id);
    expect(showPicks(s.filters.browse.lists)).toBe(true);
    expect(data.picks.map((p) => p.name)).toEqual([
      "For Kids",
      "Home",
      "Books",
    ]);
    expect(ids()).not.toContain("pick-children");
    s.filters.browse.lists.query = "family life";
    expect(showPicks(s.filters.browse.lists)).toBe(false);
    expect(ids()).toEqual(["pick-children"]);
    expect(listSummary(data, s, "pick-children", tr)).toBe("2 wishes");
    s.filters.browse.lists.available = true;
    expect(ids()).toEqual([]);
  });
  it("counts accessible favorites and only falls back when no category was selected", () => {
    const s = start("start");
    s.favorites.lists = [];
    s.filters.favorites.wishes.query = "coffee";
    s.unavailable = ["book"];
    const counts = favoriteCounts(data, s);
    expect(counts).toEqual({ lists: 0, wishes: 2, people: 2 });
    expect(defaultFavorite(counts)).toBe("wishes");
    expect(results(data, s, "favorites", "en").map((w) => w.id)).toEqual([
      "coffee",
    ]);
    s.choseFavoriteCategory = true;
    expect(results(data, s, "favorites", "en")).toEqual([]);
  });
  it("keeps the reserver's bookmark, hides the wish from Browse and restores availability on cancellation", () => {
    const s = start("start");
    s.categories.browse = "wishes";
    s.categories.favorites = "wishes";
    s.choseFavoriteCategory = true;
    Object.assign(s, reserveSample(s, "flowers", false, false));
    const visible = (scope: "browse" | "favorites") =>
      results(data, s, scope, "en").some((w) => w.id === "flowers");
    expect(visible("browse")).toBe(false);
    expect(visible("favorites")).toBe(true);
    expect(listSummary(data, s, "garden", tr)).toBe("1 available · 1 reserved");
    expect(reserveSample(s, "flowers", true, false)).toEqual({});
    Object.assign(s, reserveSample(s, "flowers", true, true));
    expect(s.reserved).toEqual(["flowers"]);
    expect(s.groups.flowers).toEqual({ pending: [], joined: [] });
    Object.assign(s, releaseSample(s, "flowers"));
    expect(s.groups).toEqual({});
    expect(visible("browse")).toBe(true);
    expect(visible("favorites")).toBe(true);
    expect(listSummary(data, s, "garden", tr)).toBe("2 available");
  });
  it("requires sign-in, availability and consent to create groups on Free", () => {
    expect(reserveSample(start("guest"), "flowers", true, true)).toEqual({});
    const s = start("race");
    s.signed = true;
    expect(reserveSample(s, "flowers", true, true)).toEqual({
      unavailable: ["flowers"],
    });
    expect(reserveSample(start("start"), "flowers", true, true)).toMatchObject({
      reserved: ["flowers"],
      groups: { flowers: { pending: [], joined: [] } },
    });
  });
  it("copies once per other owned list with unique IDs, independent details and the same hidden and fulfilled state", () => {
    const s = start("start");
    const wish: Wish = {
      ...initialDraft,
      id: 8,
      title: "Test",
      list: "",
      hidden: true,
      photo: { source: "book", alt: "A book" },
    };
    s.wishes = [wish];
    s.removed = [9];
    s.fulfilled = [8];
    const patch = copyToLists(s, wish, [
      "",
      "party",
      "winter",
      "party",
      "unknown",
    ]);
    expect(patch.wishes.map((w) => w.list)).toEqual(["party", "winter", ""]);
    expect(patch.fulfilled).toEqual([8, 10, 11]);
    expect(patch.wishes[0]).toMatchObject({
      id: 10,
      title: "Test",
      hidden: true,
      photo: wish.photo,
    });
    expect(patch.wishes[0].photo).not.toBe(wish.photo);
    expect(s.wishes).toEqual([wish]);
  });
  it("limits external taps to valid web addresses and keeps demo addresses local", () => {
    expect(productLink(sampleUrl)?.sample).toBe(true);
    expect(productLink("https://wishlist.fi/path")).toEqual({
      host: "wishlist.fi",
      href: "https://wishlist.fi/path",
      sample: false,
    });
    for (const value of [
      "",
      "file:///tmp/file",
      "javascript:alert(1)",
      "https://user@site.test",
    ])
      expect(productLink(value)).toBeNull();
  });
});
