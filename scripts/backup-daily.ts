import { get } from "@vercel/blob";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import {
  backupLimits,
  type BackupManifest,
  type BackupMedia,
  backupMediaPath,
  backupPostgresMajor as postgresMajor,
  readBackupMediaPaths,
  readBackupTables,
} from "./lib/backup-data";
import { operationsTarget } from "./lib/operations-target";

const archiveLimit = 200 * 1024 * 1024;
const postgresEnvironment = {
  PATH: process.env.PATH,
  NODE_ENV: process.env.NODE_ENV,
  LC_ALL: "C",
  TZ: "UTC",
};
const postgresOptions = "-c timezone=UTC -c statement_timeout=60s";
let stage = "configuration";

const command = (
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv = postgresEnvironment,
) =>
  execFileSync(executable, args, {
    env,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 180_000,
  }).toString();

const inWorkspace = async <T>(work: (directory: string) => Promise<T>) => {
  const directory = await mkdtemp(path.join(tmpdir(), "wishlist-backup-"));
  try {
    return await work(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

const inLocalPostgres = async <T>(
  directory: string,
  work: (environment: NodeJS.ProcessEnv, client: pg.Client) => Promise<T>,
) => {
  await mkdir(directory, { mode: 0o700 });
  const data = path.join(directory, "data");
  const environment = {
    ...postgresEnvironment,
    PGHOST: directory,
    PGUSER: "postgres",
    PGDATABASE: "postgres",
    PGOPTIONS: postgresOptions,
  };
  command("initdb", [
    "-D",
    data,
    "-U",
    "postgres",
    "-A",
    "trust",
    "--locale=C",
    "-E",
    "UTF8",
  ]);
  const client = new pg.Client({
    host: directory,
    user: "postgres",
    database: "postgres",
    options: postgresOptions,
    connectionTimeoutMillis: 10_000,
  });
  try {
    command("pg_ctl", [
      "-D",
      data,
      "-l",
      path.join(directory, "postgres.log"),
      "-w",
      "-t",
      "30",
      "-o",
      `-c listen_addresses= -c unix_socket_directories=${directory}`,
      "start",
    ]);
    await client.connect();
    return await work(environment, client);
  } finally {
    await client.end().catch(() => {});
    command("pg_ctl", [
      "-D",
      data,
      "-w",
      "-t",
      "15",
      "-m",
      "immediate",
      "stop",
    ]);
  }
};

const copyBounded = async (
  stream: Readable,
  destination: string,
  limit: number,
) => {
  const digest = createHash("sha256");
  let bytes = 0;
  await pipeline(
    stream,
    new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > limit) {
          callback(new Error("Backup data exceeds the reviewed size limit."));
          return;
        }
        digest.update(chunk);
        callback(null, chunk);
      },
    }),
    createWriteStream(destination, { mode: 0o600, flags: "wx" }),
  );
  return { bytes, sha256: digest.digest("hex") };
};

const fileDigest = async (filename: string) => {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(filename)) digest.update(chunk);
  return digest.digest("hex");
};

const capture = async (
  directory: string,
  client: pg.Client,
  sourceEnvironment: NodeJS.ProcessEnv,
  fetchMedia: (pathname: string) => Promise<Readable>,
) => {
  const dump = path.join(directory, "database.dump");
  stage = "source snapshot";
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  let snapshot: { token: string; capturedAt: Date };
  let tables: BackupManifest["tables"];
  let mediaPaths: string[];
  try {
    const {
      rows: [source],
    } = await client.query<{ version: number; bytes: number }>(
      "SELECT current_setting('server_version_num')::int AS version, pg_database_size(current_database())::float8 AS bytes",
    );
    const version = command("pg_dump", ["--version"]).match(/(\d+)\.(\d+)/);
    assert(version && Number(version[1]) === postgresMajor);
    assert.equal(Math.floor(source.version / 10_000), postgresMajor);
    assert(source.version <= postgresMajor * 10_000 + Number(version[2]));
    assert(source.bytes < backupLimits.databaseBytes);
    ({
      rows: [snapshot],
    } = await client.query<typeof snapshot>(
      'SELECT pg_export_snapshot() AS token, transaction_timestamp() AS "capturedAt"',
    ));
    tables = await readBackupTables(client);
    mediaPaths = await readBackupMediaPaths(client);
    assert(mediaPaths.length <= backupLimits.mediaObjects);
    assert(mediaPaths.every((name) => backupMediaPath.test(name)));
    command(
      "pg_dump",
      [
        "--format=custom",
        "--no-owner",
        "--no-acl",
        "--schema=public",
        "--lock-wait-timeout=10s",
        `--snapshot=${snapshot.token}`,
        `--file=${dump}`,
      ],
      sourceEnvironment,
    );
  } finally {
    await client.query("ROLLBACK");
  }

  stage = "media capture";
  await mkdir(path.join(directory, "media/images"), {
    recursive: true,
    mode: 0o700,
  });
  const media: BackupMedia[] = [];
  let remaining = backupLimits.mediaBytes;
  for (const pathname of mediaPaths) {
    const stream = await fetchMedia(pathname);
    const result = await copyBounded(
      stream,
      path.join(directory, "media", pathname),
      remaining,
    );
    remaining -= result.bytes;
    media.push({ pathname, ...result });
  }
  const manifest: BackupManifest = {
    capturedAt: snapshot.capturedAt.toISOString(),
    postgresMajor,
    tables,
    media,
  };
  await writeFile(
    path.join(directory, "manifest.json"),
    JSON.stringify(manifest),
    { mode: 0o600 },
  );
  return manifest;
};

const verify = async (directory: string, manifest: BackupManifest) => {
  stage = "isolated restore";
  assert.equal(manifest.postgresMajor, postgresMajor);
  assert(manifest.tables.length > 0);
  assert(manifest.media.length <= backupLimits.mediaObjects);
  assert.equal(
    new Set(manifest.media.map(({ pathname }) => pathname)).size,
    manifest.media.length,
  );
  for (const item of manifest.media) {
    assert(backupMediaPath.test(item.pathname));
    const filename = path.join(directory, "media", item.pathname);
    assert.equal((await stat(filename)).size, item.bytes);
    assert.equal(await fileDigest(filename), item.sha256);
  }
  await inLocalPostgres(
    path.join(directory, "restore"),
    async (environment, client) => {
      const dump = path.join(directory, "database.dump");
      const contents = command("pg_restore", ["--list", dump]);
      if (/^\d+; \d+ \d+ SCHEMA - public /m.test(contents))
        await client.query("DROP SCHEMA public");
      command(
        "pg_restore",
        [
          "--dbname=postgres",
          "--exit-on-error",
          "--no-owner",
          "--no-privileges",
          dump,
        ],
        environment,
      );
      assert.deepEqual(await readBackupTables(client), manifest.tables);
      const referenced = await readBackupMediaPaths(client);
      assert.deepEqual(
        referenced.toSorted(),
        manifest.media.map(({ pathname }) => pathname).toSorted(),
      );
    },
  );
};

const archivable = ["database.dump", "manifest.json", "media"];
const encrypt = (directory: string, recipient: string, gpgHome: string) => {
  stage = "archive encryption";
  const archive = path.join(directory, "wishlist.tar.gpg");
  const tar = path.join(directory, "wishlist.tar");
  command("tar", ["-C", directory, "-cf", tar, ...archivable]);
  command("gpg", [
    "--homedir",
    gpgHome,
    "--batch",
    "--trust-model",
    "always",
    "--recipient",
    recipient,
    "--cipher-algo",
    "AES256",
    "--compress-algo",
    "none",
    "--output",
    archive,
    "--encrypt",
    tar,
  ]);
  return archive;
};

const verifyTar = async (stream: Readable) =>
  inWorkspace(async (directory) => {
    stage = "archive validation";
    const tar = path.join(directory, "restore.tar");
    await copyBounded(stream, tar, archiveLimit);
    const entries = command("tar", ["-tf", tar]).trim().split("\n");
    const types = command("tar", ["-tvf", tar]).trim().split("\n");
    assert.equal(entries.length, types.length);
    assert(entries.length <= backupLimits.mediaObjects + 4);
    assert.equal(new Set(entries).size, entries.length);
    const files = entries.filter((_entry, index) =>
      types[index].startsWith("-"),
    );
    assert(
      entries.every((entry, index) => {
        if (types[index].startsWith("d"))
          return ["media/", "media/images/"].includes(entry);
        return (
          types[index].startsWith("-") &&
          (["database.dump", "manifest.json"].includes(entry) ||
            (entry.startsWith("media/") &&
              backupMediaPath.test(entry.slice(6))))
        );
      }),
    );
    assert(files.includes("database.dump") && files.includes("manifest.json"));
    command("tar", [
      "--no-same-owner",
      "--no-same-permissions",
      "-xf",
      tar,
      "-C",
      directory,
    ]);
    const manifest: BackupManifest = JSON.parse(
      await readFile(path.join(directory, "manifest.json"), "utf8"),
    );
    assert.deepEqual(
      files.toSorted(),
      [
        "database.dump",
        "manifest.json",
        ...manifest.media.map(({ pathname }) => `media/${pathname}`),
      ].toSorted(),
    );
    await verify(directory, manifest);
    return manifest;
  });

const required = (name: string) => {
  const value = process.env[name];
  assert(value, `Missing ${name}`);
  return value;
};

const upload = async (
  file: string,
  bucket: string,
  owner: string,
  key: string,
  type: string,
) => {
  const digest = await fileDigest(file);
  const checksum = Buffer.from(digest, "hex").toString("base64");
  const response: { ChecksumSHA256?: string } = JSON.parse(
    command(
      "aws",
      [
        "s3api",
        "put-object",
        "--no-cli-pager",
        "--output",
        "json",
        "--bucket",
        bucket,
        "--expected-bucket-owner",
        owner,
        "--key",
        key,
        "--if-none-match",
        "*",
        "--body",
        file,
        "--checksum-sha256",
        checksum,
        "--content-type",
        type,
      ],
      process.env,
    ),
  );
  assert.equal(response.ChecksumSHA256, checksum);
  return digest;
};

const configureRecipient = async (
  directory: string,
  recipient: string,
  publicKey: string,
) => {
  assert(/^[A-F0-9]{40}$/.test(recipient));
  const gpgHome = path.join(directory, "gpg");
  await mkdir(gpgHome, { mode: 0o700 });
  const key = path.join(directory, "recipient.asc");
  await writeFile(key, publicKey, { mode: 0o600 });
  command("gpg", ["--homedir", gpgHome, "--batch", "--import", key]);
  const fingerprints = command("gpg", [
    "--homedir",
    gpgHome,
    "--batch",
    "--with-colons",
    "--list-keys",
    recipient,
  ]);
  const primary = fingerprints
    .split("\n")
    .find((line) => line.startsWith("fpr:"))
    ?.split(":")[9];
  assert.equal(primary, recipient);
  return gpgHome;
};

const runProduction = async () => {
  const direct = required("BACKUP_DIRECT_URL");
  const host = required("BACKUP_DATABASE_HOST");
  const database = required("BACKUP_DATABASE_NAME");
  const token = required("BACKUP_BLOB_TOKEN");
  const store = required("BACKUP_BLOB_STORE_ID");
  const bucket = required("BACKUP_BUCKET");
  const owner = required("BACKUP_BUCKET_OWNER");
  const recipient = required("BACKUP_KEY_FINGERPRINT");
  const publicKey = Buffer.from(
    required("BACKUP_PUBLIC_KEY_BASE64"),
    "base64",
  ).toString("utf8");
  operationsTarget(direct, { host, port: "5432", database, schema: "public" });
  assert(host.endsWith(".neon.tech") && !host.includes("-pooler."));
  assert(/^store_[a-z0-9]+$/i.test(store));
  assert(token.startsWith("vercel_blob_rw_"));
  assert.equal(
    `store_${token.split("_")[3]}`.toLowerCase(),
    store.toLowerCase(),
  );
  assert(/^\d{12}$/.test(owner));
  const source = new URL(direct);
  const user = decodeURIComponent(source.username);
  const password = decodeURIComponent(source.password);
  assert.equal(user, "wishlist_backup");
  assert(password);
  const client = new pg.Client({
    host,
    port: 5432,
    database,
    user,
    password,
    ssl: { rejectUnauthorized: true },
    options: `${postgresOptions} -c default_transaction_read_only=on -c idle_in_transaction_session_timeout=300000`,
    connectionTimeoutMillis: 15_000,
  });
  await inWorkspace(async (directory) => {
    const gpgHome = await configureRecipient(directory, recipient, publicKey);
    await mkdir(path.join(directory, "capture"), { mode: 0o700 });
    const captureDirectory = path.join(directory, "capture");
    const environment = {
      ...postgresEnvironment,
      PGHOST: host,
      PGPORT: "5432",
      PGDATABASE: database,
      PGUSER: user,
      PGPASSWORD: password,
      PGSSLMODE: "verify-full",
      PGSSLROOTCERT: "/etc/ssl/certs/ca-certificates.crt",
      PGCONNECT_TIMEOUT: "15",
      PGOPTIONS: `${postgresOptions} -c default_transaction_read_only=on`,
    };
    stage = "source connection";
    let manifest: BackupManifest;
    try {
      await client.connect();
      manifest = await capture(
        captureDirectory,
        client,
        environment,
        async (pathname) => {
          const result = await get(pathname, {
            access: "private",
            token,
            abortSignal: AbortSignal.timeout(20_000),
          });
          assert(result?.statusCode === 200 && result.stream);
          return Readable.from(result.stream);
        },
      );
    } finally {
      await client.end().catch(() => {});
    }
    await verify(captureDirectory, manifest);
    const archive = encrypt(captureDirectory, recipient, gpgHome);
    assert((await stat(archive)).size < archiveLimit);
    stage = "archive upload";
    const id = `${manifest.capturedAt.replaceAll(":", "-")}-${randomUUID()}`;
    const archiveKey = `archives/${id}.tar.gpg`;
    const archiveSha256 = await upload(
      archive,
      bucket,
      owner,
      archiveKey,
      "application/pgp-encrypted",
    );
    stage = "verification receipt";
    const receipt = {
      capturedAt: manifest.capturedAt,
      verifiedAt: new Date().toISOString(),
      archiveKey,
      archiveSha256,
      keyFingerprint: recipient,
      postgresMajor,
      tables: manifest.tables.length,
      mediaObjects: manifest.media.length,
      mediaBytes: manifest.media.reduce((sum, item) => sum + item.bytes, 0),
    };
    const receiptFile = path.join(directory, "receipt.json");
    await writeFile(receiptFile, JSON.stringify(receipt), { mode: 0o600 });
    await upload(
      receiptFile,
      bucket,
      owner,
      `verified/${id}.json`,
      "application/json",
    );
    console.log(JSON.stringify({ ok: true, ...receipt }));
  });
};

const selfTest = async () =>
  inWorkspace(async (directory) => {
    const sourceDirectory = path.join(directory, "source");
    const captureDirectory = path.join(directory, "capture");
    await mkdir(captureDirectory, { mode: 0o700 });
    const manifest = await inLocalPostgres(
      sourceDirectory,
      async (environment, client) => {
        await client.query(`
          CREATE TABLE "Media" (pathname text, "variantWidths" int[], provider text, state text, "wishlistId" int, "wishId" int, "userId" int);
          INSERT INTO "Media" VALUES ('images/00000000-0000-0000-0000-000000000001.webp', ARRAY[200], 'VERCEL', 'READY', 1, NULL, NULL);
          INSERT INTO "Media" VALUES ('images/00000000-0000-0000-0000-000000000002.webp', '{}', 'VERCEL', 'READY', NULL, NULL, NULL);
          CREATE TABLE "Wish" (id serial PRIMARY KEY, title text);
          INSERT INTO "Wish" (title) VALUES ('Fictional wish');
          CREATE ROLE wishlist_backup LOGIN NOINHERIT;
          GRANT USAGE ON SCHEMA public TO wishlist_backup;
          GRANT SELECT ON ALL TABLES IN SCHEMA public TO wishlist_backup;
          GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO wishlist_backup;
          ALTER ROLE wishlist_backup SET default_transaction_read_only = on;
        `);
        const reader = new pg.Client({
          host: sourceDirectory,
          user: "wishlist_backup",
          database: "postgres",
        });
        try {
          await reader.connect();
          const privileges = await reader.query(
            `SELECT has_table_privilege(current_user, 'public."Wish"', 'INSERT') AS writable`,
          );
          assert.equal(privileges.rows[0].writable, false);
          const captured = await capture(
            captureDirectory,
            reader,
            { ...environment, PGUSER: "wishlist_backup" },
            async (pathname) =>
              Readable.from([Buffer.from(`Fictional bytes: ${pathname}`)]),
          );
          assert.equal(captured.media.length, 2);
          return captured;
        } finally {
          await reader.end();
        }
      },
    );
    await verify(captureDirectory, manifest);
    const gpgHome = path.join(directory, "test-gpg");
    await mkdir(gpgHome, { mode: 0o700 });
    command("gpg", [
      "--homedir",
      gpgHome,
      "--batch",
      "--pinentry-mode",
      "loopback",
      "--passphrase",
      "",
      "--quick-generate-key",
      "Wishlist backup fixture",
      "ed25519",
      "cert",
      "1d",
    ]);
    const fingerprint = command("gpg", [
      "--homedir",
      gpgHome,
      "--with-colons",
      "--list-keys",
    ])
      .split("\n")
      .find((line) => line.startsWith("fpr:"))
      ?.split(":")[9];
    assert(fingerprint);
    command("gpg", [
      "--homedir",
      gpgHome,
      "--batch",
      "--pinentry-mode",
      "loopback",
      "--passphrase",
      "",
      "--quick-add-key",
      fingerprint,
      "cv25519",
      "encr",
      "1d",
    ]);
    const publicKey = command("gpg", [
      "--homedir",
      gpgHome,
      "--armor",
      "--export",
      fingerprint,
    ]);
    const encryptHome = await configureRecipient(
      directory,
      fingerprint,
      publicKey,
    );
    const archive = encrypt(captureDirectory, fingerprint, encryptHome);
    const orderedTar = path.join(directory, "decrypted.tar");
    command("gpg", [
      "--homedir",
      gpgHome,
      "--batch",
      "--output",
      orderedTar,
      "--decrypt",
      archive,
    ]);
    assert.deepEqual(await verifyTar(createReadStream(orderedTar)), manifest);
    await writeFile(
      path.join(captureDirectory, "media", manifest.media[0].pathname),
      "corrupted",
    );
    await assert.rejects(() => verify(captureDirectory, manifest));
    console.log(
      "Fictional snapshot, image selection, restore, encryption, decryption and corruption checks passed.",
    );
  });

try {
  const mode = process.argv[2];
  if (mode === "--self-test") await selfTest();
  else if (mode === "--verify-tar") {
    const manifest = await verifyTar(process.stdin);
    console.log(
      JSON.stringify({
        ok: true,
        capturedAt: manifest.capturedAt,
        tables: manifest.tables.length,
        mediaObjects: manifest.media.length,
      }),
    );
  } else {
    assert.equal(mode, undefined);
    await runProduction();
  }
} catch (error) {
  if (process.argv[2] === "--self-test") console.error(error);
  console.error(
    JSON.stringify({
      ok: false,
      stage,
      code: error instanceof Error ? error.name : "Unknown",
    }),
  );
  process.exitCode = stage === "configuration" ? 2 : 1;
}
