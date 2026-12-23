import { afterEach, expect, it, vi } from "vitest";
import { redirectSystemPath } from "../app/+native-intent";
import {
  guestLink,
  listenForLinks,
  liveWebsite,
  parseGuestLink,
  parseRecordLink,
  recordLink,
  testWebsite,
} from "./links";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("only opens a group review for an exact local reservation address", () => {
  const path = "/fi/reservations/group-7";
  expect(parseRecordLink(testWebsite + path, testWebsite)).toEqual({
    locale: "fi",
    target: { kind: "group", reservationId: "group-7" },
  });
  for (const suffix of ["/", "?accept=1", "#secret", "%2fother", "/edit"])
    expect(
      parseRecordLink(testWebsite + path + suffix, testWebsite),
    ).toBeNull();
  expect(parseRecordLink(liveWebsite + path, liveWebsite)).toBeNull();
  expect(parseRecordLink(testWebsite + path, liveWebsite)).toBeNull();
});
it("keeps invitation reviews on exact local website paths", () => {
  const path = "/fi/invitations/abc-123";
  expect(parseRecordLink(testWebsite + path, testWebsite)).toEqual({
    locale: "fi",
    target: { kind: "invitation", invitationId: "abc-123" },
  });
  for (const suffix of ["/", "?join=1", "#secret", "%2fother", "/edit"])
    expect(
      parseRecordLink(testWebsite + path + suffix, testWebsite),
    ).toBeNull();
  expect(parseRecordLink(liveWebsite + path, liveWebsite)).toBeNull();
  expect(parseRecordLink(testWebsite + path, liveWebsite)).toBeNull();
});
it("shares guest secrets only in fragments on the matching website", () => {
  const token = "b".repeat(32);
  expect(guestLink(liveWebsite, "fi", token)).toBe(
    `https://wishlist.fi/fi/guest#${token}`,
  );
  for (const origin of [testWebsite, "https://paired.local:3019"])
    expect(guestLink(origin, "en", token)).toBe(
      `https://127.0.0.1:3018/en/guest#${token}`,
    );
});
it("only accepts exact local guest fragments outside record navigation", () => {
  const token = "b".repeat(32);
  const url = testWebsite + "/fi/guest#" + token;
  expect(parseGuestLink(url, testWebsite)).toEqual({ locale: "fi", token });
  expect(parseRecordLink(url, testWebsite)).toBeNull();
  expect(parseGuestLink(url, liveWebsite)).toBeNull();
  for (const bad of [
    url + "x",
    url + "?list=1",
    url.slice(0, -1),
    url.replace("#", "?"),
    url.replace(testWebsite, liveWebsite),
  ])
    expect(parseGuestLink(bad, testWebsite)).toBeNull();
});
const wish = { kind: "wish", listId: "list_1", wishId: "wish-1" } as const;
const list = { kind: "list", listId: "list_1", page: 1 } as const;
it("restricts test Universal Links to the signed build and public fixtures", () => {
  const phone = "https://mac.local:3019";
  const path = "/en/lists/e2e-mobile-weekend/wishes/e2e-mobile-books";
  const url = `https://wishlist-sessions-links-66.vercel.app${path}`;
  const book = {
    kind: "wish",
    listId: "e2e-mobile-weekend",
    wishId: "e2e-mobile-books",
  } as const;
  vi.stubEnv("EXPO_PUBLIC_TEST_LINKS", "0");
  expect(parseRecordLink(url, phone)).toBeNull();
  vi.stubEnv("EXPO_PUBLIC_TEST_LINKS", "wishlist-sessions-links-66.vercel.app");
  expect(recordLink(phone, "en", book)).toBe(url);
  expect(parseRecordLink(url, phone)).toEqual({ locale: "en", target: book });
  expect(parseRecordLink(testWebsite + path, phone)?.target).toEqual(book);
  expect(recordLink(phone, "fi", { ...list, listId: book.listId })).toBe(
    "https://wishlist-sessions-links-66.vercel.app/fi/lists/e2e-mobile-weekend",
  );
  expect(recordLink(phone, "en", wish)).toBe(
    recordLink(testWebsite, "en", wish),
  );
  for (const origin of [testWebsite, liveWebsite, "https://other.example:3019"])
    expect(parseRecordLink(url, origin)).toBeNull();
  for (const invalid of [
    url + "?next=/",
    url + "#secret",
    url + "/edit",
    phone + path,
    "https://mac.local" + path,
    "https://wishlist-sessions-links-66.vercel.app/en/lists/private",
    "https://wishlist-sessions-links-66.vercel.app/fi/password-reset/token",
  ])
    expect(parseRecordLink(invalid, phone)).toBeNull();
});
it("hands off the signed phone links on launch and while the app is running", () => {
  vi.stubGlobal("__DEV__", false);
  vi.stubEnv("EXPO_PUBLIC_TEST_LINKS", "wishlist-sessions-links-66.vercel.app");
  vi.stubEnv("EXPO_PUBLIC_API_ORIGIN", "https://mac.local:3019");
  const listId = "e2e-mobile-weekend";
  const path = `https://wishlist-sessions-links-66.vercel.app/en/lists/${listId}/wishes/e2e-mobile-books`;
  expect(redirectSystemPath({ initial: true, path })).toBe("/");
  const open = vi.fn();
  const stop = listenForLinks(open);
  try {
    expect(open).toHaveBeenCalledWith({
      locale: "en",
      target: { kind: "wish", listId, wishId: "e2e-mobile-books" },
    });
    redirectSystemPath({ initial: false, path: `${path}#guest` });
    expect(open).toHaveBeenCalledTimes(1);
    expect(
      redirectSystemPath({
        initial: false,
        path: `https://wishlist-sessions-links-66.vercel.app/fi/lists/${listId}`,
      }),
    ).toBeNull();
    expect(open).toHaveBeenLastCalledWith({
      locale: "fi",
      target: { kind: "list", listId, page: 1 },
    });
  } finally {
    stop();
  }
});
it("shares only localized viewing paths and separates test and production records", () => {
  for (const locale of ["en", "fi"] as const) {
    for (const target of [list, wish]) {
      const suffix = target.kind === "list" ? "" : "/wishes/wish-1";
      const url = recordLink(liveWebsite, locale, target);
      expect(url).toBe(`https://wishlist.fi/${locale}/lists/list_1${suffix}`);
      expect(parseRecordLink(url, liveWebsite)).toEqual({ locale, target });
      expect(parseRecordLink(url, testWebsite)).toBeNull();
      const test = recordLink("https://mac.local:3019", locale, target);
      expect(parseRecordLink(test, liveWebsite)).toBeNull();
      expect(parseRecordLink(test, testWebsite)).toEqual({ locale, target });
    }
  }
});
it.each([
  "http://wishlist.fi/en/lists/a",
  "https://wishlist.fi@other.example/en/lists/a",
  "https://user@wishlist.fi/en/lists/a",
  "https://wishlist.fi:443/en/lists/a",
  "https://wishlist.fi.evil.example/en/lists/a",
  "//wishlist.fi/en/lists/a",
  "/en/lists/a",
  "https://wishlist.fi/fi/guest/lists/a#guest",
  ...[
    "lists/a",
    "fi/en/lists/a",
    "sv/lists/a",
    "fi/lists/new",
    "en/lists/a/wishes/new",
    "en/lists/new/wishes/b",
    "fi/lists/a?next=/",
    "en/lists/a#secret",
    "en/lists/a/",
    "en/lists/a/edit",
    "en/lists/a%2Fb",
    "en/lists/a%5cb",
    "en/lists/a\\b",
    "en/lists/a/../b",
    "en/lists/a/%2e%2e/b",
    "en/lists/a\n",
    "en/lists/a/wishes/b/delete",
    "fi/invitations/link",
    "en/password-reset/token",
    "en/email-verification",
    `en/lists/${"a".repeat(129)}`,
  ].map((path) => `${liveWebsite}/${path}`),
])("does not claim non-viewing or malformed links (%#)", (url) => {
  expect(parseRecordLink(url, liveWebsite)).toBeNull();
});
it("handles an initial link once and receives later links without putting them in router history", () => {
  vi.stubGlobal("__DEV__", false);
  vi.stubEnv("EXPO_PUBLIC_API_ORIGIN", liveWebsite);
  const link = recordLink(liveWebsite, "fi", wish);
  expect(redirectSystemPath({ initial: true, path: link })).toBe("/");
  const open = vi.fn();
  const stop = listenForLinks(open);
  try {
    expect(open).toHaveBeenCalledWith({ locale: "fi", target: wish });
    for (const path of [
      "wishlist-dev://view/en/lists/list_1",
      `${link}#secret`,
      recordLink(liveWebsite, "en", list),
    ])
      expect(redirectSystemPath({ initial: false, path })).toBeNull();
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenLastCalledWith({ locale: "en", target: list });
  } finally {
    stop();
  }
  const late = vi.fn();
  listenForLinks(late)();
  expect(late).not.toHaveBeenCalled();
});
it("reports an unavailable Wishlist link without retaining private data or intercepting provider callbacks", () => {
  vi.stubGlobal("__DEV__", true);
  vi.stubEnv("EXPO_PUBLIC_API_ORIGIN", testWebsite);
  redirectSystemPath({
    initial: true,
    path: "wishlist-dev://view/en/lists/private/edit#secret",
  });
  const open = vi.fn(),
    unavailable = vi.fn();
  const stop = listenForLinks(open, unavailable);
  try {
    expect(unavailable).toHaveBeenCalledWith();
    redirectSystemPath({
      initial: false,
      path: "com.google.test:/oauth?code=private",
    });
    expect(unavailable).toHaveBeenCalledTimes(1);
    redirectSystemPath({
      initial: false,
      path: testWebsite + "/fi/lists/not/valid",
    });
    expect(unavailable).toHaveBeenCalledTimes(2);
    expect(open).not.toHaveBeenCalled();
  } finally {
    stop();
  }
  listenForLinks(open, unavailable)();
  expect(unavailable).toHaveBeenCalledTimes(2);
});
it("keeps simulator rehearsal out of release builds and preserves the prototype route", () => {
  const path = "wishlist-dev://view/en/lists/list_1";
  vi.stubEnv("EXPO_PUBLIC_API_ORIGIN", "");
  expect(redirectSystemPath({ path, initial: true })).toBe(path);
  vi.stubEnv("EXPO_PUBLIC_API_ORIGIN", testWebsite);
  const open = vi.fn();
  const stop = listenForLinks(open);
  try {
    vi.stubGlobal("__DEV__", false);
    redirectSystemPath({ path, initial: false });
    expect(open).not.toHaveBeenCalled();
    vi.stubGlobal("__DEV__", true);
    redirectSystemPath({ path, initial: false });
    expect(open).toHaveBeenCalledWith({ locale: "en", target: list });
  } finally {
    stop();
  }
});
