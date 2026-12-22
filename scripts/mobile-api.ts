import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { assertTestDatabase, testEnvironment } from "../e2e/environment";
import { phoneHostname } from "./mobile-test-host";

// The simulator reaches the Mac via loopback. Run the existing test services
// first. Never inherit provider settings or a database URL from .env.local.
const env = {
  ...process.env,
  ...testEnvironment,
  WISHLIST_MODERATOR_ID: process.env.WISHLIST_TEST_MODERATOR_ID ?? "",
  GOOGLE_IOS_CLIENT_ID: process.env.WISHLIST_TEST_GOOGLE_IOS_CLIENT_ID ?? "",
  // The Mac website performs the guest exchange. Only the phone's
  // Turnstile widget runs on the paired gateway hostname.
  APP_URL: "https://127.0.0.1:3018",
  WISHLIST_TEST_CHALLENGE_HOST: phoneHostname ?? "",
};
if (phoneHostname) {
  const keys = parseEnv(
    readFileSync(".local/mobile/phone-sessions/turnstile.env", "utf8"),
  );
  for (const field of [
    "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
    "TURNSTILE_SECRET_KEY",
  ] as const) {
    const value = keys[field];
    if (!value || !/^0x[a-zA-Z0-9_-]+$/.test(value))
      throw new Error("Expected a complete development Turnstile key pair");
    env[field] = value;
  }
}
assertTestDatabase(env);
if (process.argv.includes("--admin")) {
  if (env.WISHLIST_MODERATOR_ID) throw new Error("Choose one local reviewer.");
  const { prepareLocalAdmin } = await import("./mobile-admin");
  env.WISHLIST_MODERATOR_ID = await prepareLocalAdmin();
}
if (process.env.WISHLIST_TEST_APPLE === "1") {
  const folder = resolve(".local/mobile/apple-sessions");
  const keys = readdirSync(folder).filter((file) =>
    /^AuthKey_[A-Z0-9]{10}\.p8$/.test(file),
  );
  if (keys.length !== 1)
    throw new Error("Expected one Apple test signing key.");
  env.WISHLIST_APPLE_TEAM = readFileSync(
    ".local/mobile/phone-sessions/enrolled-team",
    "utf8",
  ).trim();
  env.WISHLIST_APPLE_KEY_PATH = resolve(folder, keys[0]);
  env.WISHLIST_APPLE_GRANT_PATH = resolve(folder, "grant-v1.key");
  if (!existsSync(env.WISHLIST_APPLE_GRANT_PATH))
    writeFileSync(env.WISHLIST_APPLE_GRANT_PATH, randomBytes(32), {
      flag: "wx",
      mode: 0o600,
    });
  for (const file of [
    env.WISHLIST_APPLE_KEY_PATH,
    env.WISHLIST_APPLE_GRANT_PATH,
  ]) {
    const stat = lstatSync(file);
    if (!stat.isFile() || (stat.mode & 0o077) !== 0)
      throw new Error("Apple test keys must be private files with mode 600.");
  }
}
const directory = ".local/mobile/step-6-2";
const result = spawnSync(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    // Turbopack repeatedly sent chunk restarts to the local guest page.
    "--webpack",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3018",
    "--experimental-https",
    "--experimental-https-key",
    `${directory}/key.pem`,
    "--experimental-https-cert",
    `${directory}/cert.pem`,
    // Trust the loopback certificate for Next server-action redirects in this process only.
    "--experimental-https-ca",
    `${directory}/cert.pem`,
  ],
  { env, stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
