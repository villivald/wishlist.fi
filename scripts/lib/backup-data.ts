import { createHash } from "node:crypto";
import type pg from "pg";

export const backupPostgresImage = "postgres:18.7-alpine";
export const backupPostgresMajor = 18;

export const backupLimits = {
  databaseBytes: 128 * 1024 * 1024,
  mediaBytes: 64 * 1024 * 1024,
  mediaObjects: 1000,
};

export const backupMediaPath = /^images\/[a-f0-9-]{36}(?:-\d{2,4})?\.webp$/;

export const sha256 = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");

export const tableDigestSql = (table: string) =>
  `SELECT count(*)::int AS rows, encode(sha256(convert_to(coalesce(jsonb_agg(row ORDER BY row::text COLLATE "C")::text,'[]'),'UTF8')),'hex') AS digest FROM (SELECT to_jsonb(t) AS row FROM public."${table.replaceAll('"', '""')}" t) data`;

export type BackupTable = { table: string; rows: number; digest: string };
export type BackupMedia = { pathname: string; bytes: number; sha256: string };
export type BackupManifest = {
  capturedAt: string;
  postgresMajor: number;
  tables: BackupTable[];
  media: BackupMedia[];
};

export const readBackupTables = async (client: pg.Client) => {
  const { rows } = await client.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE \"C\"",
  );
  const tables: BackupTable[] = [];
  for (const { tablename } of rows) {
    const { rows: digests } = await client.query<Omit<BackupTable, "table">>(
      tableDigestSql(tablename),
    );
    tables.push({ table: tablename, ...digests[0] });
  }
  return tables;
};

export const readBackupMediaPaths = async (client: pg.Client) => {
  const { rows } = await client.query<{
    pathname: string;
    variantWidths: number[];
  }>(
    `SELECT pathname, "variantWidths" FROM public."Media" WHERE provider='VERCEL' AND state='READY' AND ("wishlistId" IS NOT NULL OR "wishId" IS NOT NULL OR "userId" IS NOT NULL) ORDER BY pathname`,
  );
  return [
    ...new Set(
      rows.flatMap(({ pathname, variantWidths }) => [
        pathname,
        ...variantWidths.map(
          (width) => `${pathname.slice(0, -5)}-${width}.webp`,
        ),
      ]),
    ),
  ];
};
