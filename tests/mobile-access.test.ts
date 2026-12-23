import { expect, it } from "vitest";
import { mobileAccess } from "@/mobile-api/v1/access";
import { testEnvironment } from "../e2e/environment";

const production = {
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
  APP_URL: "https://wishlist.fi",
  MOBILE_API_MODE: "owner-read",
  MOBILE_API_OWNER_ID: "c" + "1".repeat(24),
};

it.each(["owner-read", "owner-create", "owner-daily"])(
  "defaults to off and requires an explicit owner and production target for %s",
  (mode) => {
    const configured = { ...production, MOBILE_API_MODE: mode };
    expect(mobileAccess({})).toEqual({ mode: "off" });
    expect(mobileAccess(configured)).toEqual({
      mode,
      ownerId: production.MOBILE_API_OWNER_ID,
    });
    for (const change of [
      { VERCEL_ENV: "preview" },
      { VERCEL_ENV: undefined },
      { VERCEL_TARGET_ENV: "staging" },
      { APP_URL: "https://wishlist.fi.example.test" },
      { APP_URL: "http://wishlist.fi" },
      { MOBILE_API_MODE: undefined },
      { MOBILE_API_MODE: "off" },
      { MOBILE_API_MODE: "test" },
      { MOBILE_API_MODE: "owner-write" },
      ...[
        undefined,
        "",
        "*",
        "test@example.test",
        production.MOBILE_API_OWNER_ID + ",other",
      ].map((MOBILE_API_OWNER_ID) => ({ MOBILE_API_OWNER_ID })),
    ])
      expect(mobileAccess({ ...configured, ...change })).toEqual({
        mode: "off",
      });
  },
);
it("restricts the full test API to the isolated local database", () => {
  expect(mobileAccess(testEnvironment)).toEqual({ mode: "test" });
  for (const change of [
    { VERCEL: "1" },
    { VERCEL_ENV: "preview" },
    { VERCEL_TARGET_ENV: "production" },
    { MOBILE_API_MODE: undefined },
    { DIRECT_URL: undefined },
    ...[
      "postgresql://localhost/wishlist_dev",
      testEnvironment.DATABASE_URL.replace("127.0.0.1", "remote.example.test"),
      testEnvironment.DATABASE_URL + "&host=other",
    ].map((DATABASE_URL) => ({ DATABASE_URL, DIRECT_URL: DATABASE_URL })),
  ])
    expect(mobileAccess({ ...testEnvironment, ...change })).toEqual({
      mode: "off",
    });
});
