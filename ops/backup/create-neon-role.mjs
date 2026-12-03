import dotenv from "dotenv";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const settingsFile = ".env.production-migration.local";
const host = "ep-raspy-cake-b25lbvh6.c-6.eu-central-1.aws.neon.tech";
let source;
try {
  const { DIRECT_URL } = dotenv.parse(readFileSync(settingsFile));
  source = new URL(DIRECT_URL);
} catch {
  console.error(
    `Read a valid DIRECT_URL from ${settingsFile} before continuing.`,
  );
  process.exit(1);
}

if (
  !["postgres:", "postgresql:"].includes(source.protocol) ||
  source.hostname !== host ||
  (source.port || "5432") !== "5432" ||
  source.pathname !== "/neondb" ||
  source.username !== "neondb_owner" ||
  !source.password ||
  (source.searchParams.get("schema") ?? "public") !== "public"
) {
  console.error(
    `Expected the direct neondb owner connection in ${settingsFile}.`,
  );
  process.exit(1);
}

const password = readFileSync(0, "utf8").trim();
if (!/^[a-zA-Z0-9]+$/.test(password)) {
  console.error("Supply the confirmed password through the role helper.");
  process.exit(1);
}

console.log(`Creating wishlist_backup on ${host}/neondb.`);
const result = spawnSync("psql", ["-X", "-f", "ops/backup/neon-role.sql"], {
  encoding: "utf8",
  stdio: ["ignore", "inherit", "pipe"],
  env: {
    PATH: process.env.PATH,
    TERM: process.env.TERM,
    PGHOST: host,
    PGPORT: "5432",
    PGDATABASE: "neondb",
    PGUSER: "neondb_owner",
    PGPASSWORD: decodeURIComponent(source.password),
    WISHLIST_BACKUP_NEW_PASSWORD: password,
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: "system",
    PGCONNECT_TIMEOUT: "15",
  },
});
if (result.error) {
  console.error(
    "Could not start psql. Check that the PostgreSQL client is on PATH.",
  );
} else if (result.status !== 0 && result.stderr) {
  process.stderr.write(result.stderr.replaceAll(password, "[redacted]"));
}
process.exit(result.status ?? 1);
