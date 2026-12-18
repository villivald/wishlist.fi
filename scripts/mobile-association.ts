import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { phoneTestPaths } from "../apps/mobile/src/records/test-links";

// Generate only public metadata and static fallback pages. Deploy separately
// from the application, without a Git connection or any environment variables.
const out = process.argv[2];
if (!out || readdirSync(out).length > 0)
  throw new Error("Provide an empty directory for the static link test");

const app =
  ".local/mobile/phone-sessions/Build/Build/Products/Release-iphoneos/WishlistDev.app";
const input = execFileSync("codesign", [
  "-d",
  "--xml",
  "--entitlements",
  "-",
  app,
]);
const signed = JSON.parse(
  execFileSync("plutil", ["-convert", "json", "-o", "-", "--", "-"], {
    input,
  }).toString(),
);
const id = signed["application-identifier"];
if (
  typeof id !== "string" ||
  !/^[0-9A-Z]{10}\.fi\.wishlist\.mobile\.sessions$/.test(id) ||
  signed["get-task-allow"] !== true ||
  signed["com.apple.developer.team-identifier"] !== process.env.TEAM_ID
)
  throw new Error(
    "Expected Wishlist Sessions signed by the selected development team",
  );

const data = JSON.stringify({
  applinks: {
    details: [
      {
        appIDs: [id],
        components: [
          { "#": "?*", exclude: true },
          ...phoneTestPaths.map((path) => ({ "/": path })),
        ],
      },
    ],
  },
});
const association = "/.well-known/apple-app-site-association";
mkdirSync(join(out, ".well-known"));
writeFileSync(join(out, association), data);
const headers = [
  {
    source: association,
    headers: [{ key: "Content-Type", value: "application/json" }],
  },
  {
    source: "/(.*)",
    headers: [
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Referrer-Policy", value: "no-referrer" },
      {
        key: "Content-Security-Policy",
        value:
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      },
    ],
  },
];
const rewrites = phoneTestPaths.map((source) => ({
  source,
  destination: source.startsWith("/fi/") ? "/fi.html" : "/index.html",
}));
writeFileSync(join(out, "vercel.json"), JSON.stringify({ headers, rewrites }));
for (const locale of ["en", "fi"]) {
  const fi = locale === "fi";
  const title = fi
    ? "Testilinkki avautui selaimessa"
    : "Test link opened in the browser";
  const text = fi
    ? "Tämä on Wishlist Sessionsin testisivu. Se ei sisällä tilitietoja tai oikeita toiveita."
    : "This is a Wishlist Sessions test page. It contains no account data or real wishes.";
  writeFileSync(
    join(out, fi ? "fi.html" : "index.html"),
    `<!doctype html>
<html lang="${locale}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Wishlist Sessions</title>
<style>
body { margin: 0; background: #faf8f0; color: #292731; font: 1.125rem/1.5 system-ui, sans-serif; }
main { max-width: 29rem; margin: 14vh auto; padding: 1.5rem; }
strong { background: #ffd803; padding: .2em .5em; border-radius: .4em; }
h1 { font: bold 2.25rem/1.12 Georgia, serif; }
</style>
<main><strong>Wishlist Sessions</strong><h1>${title}</h1><p>${text}</p></main>
</html>`,
  );
}
