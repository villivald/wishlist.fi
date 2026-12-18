import { readFileSync } from "node:fs";

// Keep the original IP-based build and its certificate usable independently.
const root = ".local/mobile/phone-sessions";
const named = process.env.WISHLIST_TEST_TURNSTILE === "1";
export const phoneDirectory = named ? `${root}/named` : root;
export const phoneHostname = named
  ? readFileSync(`${phoneDirectory}/hostname`, "utf8")
  : undefined;
if (
  phoneHostname !== undefined &&
  !/^[a-z0-9][a-z0-9-]{0,62}\.local$/.test(phoneHostname)
)
  throw new Error("Expected the Mac's private .local hostname");
