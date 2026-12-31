import { expect, it } from "vitest";
import { displayHost } from "./display-host";

it.each([
  ["www.verkkokauppa.com", "verkkokauppa.com"],
  ["WWW.example.co.uk:8080", "example.co.uk:8080"],
  ["shop.www.example.org", "shop.www.example.org"],
  ["www2.example.org", "www2.example.org"],
  ["www.fi", "www.fi"],
  ["[::1]:3018", "[::1]:3018"],
])("displays %s as %s", (host, expected) => {
  expect(displayHost(host)).toBe(expected);
});
