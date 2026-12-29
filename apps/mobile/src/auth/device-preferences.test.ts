import { expect, it, vi } from "vitest";
import { devicePreferences } from "./device-preferences";

function installation(data: Record<string, unknown> = {}) {
  const set = vi.fn((values: Record<string, string>) => {
    Object.assign(data, values);
  });
  return {
    set,
    open: () => devicePreferences({ get: (key) => data[key], set }),
  };
}

it("uses the device language and system appearance until explicitly changed", () => {
  const phone = installation();
  expect(phone.open().load("fi")).toEqual({ locale: "fi", appearance: "auto" });
  expect(phone.open().load("fr")).toEqual({ locale: "en", appearance: "auto" });
  expect(phone.set).not.toHaveBeenCalled();
  phone.open().language("en");
  phone.open().appearance("dark");
  expect(phone.open().load("fi")).toEqual({ locale: "en", appearance: "dark" });
  phone.open().appearance("auto");
  expect(phone.open().load("fi")).toEqual({ locale: "en", appearance: "auto" });
  expect(installation().open().load("fi")).toEqual({
    locale: "fi",
    appearance: "auto",
  });
});

it("remembers a manual shared-list selection per account and installation", () => {
  const phone = installation();
  phone.open().sharedLists("alice").save(true);
  expect(phone.open().sharedLists("alice").load()).toBe(true);
  expect(phone.open().sharedLists("bob").load()).toBe(false);
  expect(installation().open().sharedLists("alice").load()).toBe(false);
  phone.open().sharedLists("alice").save(false);
  expect(phone.open().sharedLists("alice").load()).toBe(false);
});
it("ignores each invalid setting independently", () => {
  const phone = installation({
    "wishlist.appearance": false,
    "wishlist.language": "fi",
  });
  expect(phone.open().load("en")).toEqual({ locale: "fi", appearance: "auto" });
  expect(
    installation({
      "wishlist.language": ["fi"],
      "wishlist.appearance": "light",
    })
      .open()
      .load(null),
  ).toEqual({ locale: "en", appearance: "light" });
});
