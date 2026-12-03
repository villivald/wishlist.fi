-- Run in psql as the confirmed production public-schema object owner.
\set ON_ERROR_STOP on
SELECT current_database() = 'neondb' AND current_user = 'neondb_owner' AS correct_target \gset
\if :correct_target
\else
  \echo Expected the confirmed neondb database and neondb_owner role.
  \quit 3
\endif

-- Bind the password over verified TLS so it is absent from the outer SQL text.
\getenv backup_password WISHLIST_BACKUP_NEW_PASSWORD
BEGIN;
SELECT set_config('wishlist.backup_role_password', $1, true) IS NOT NULL
\bind :backup_password
\g /dev/null

DO $backup_role$
BEGIN
  EXECUTE format(
    'CREATE ROLE wishlist_backup LOGIN NOINHERIT PASSWORD %L',
    current_setting('wishlist.backup_role_password')
  );
END
$backup_role$;
GRANT CONNECT ON DATABASE neondb TO wishlist_backup;
GRANT USAGE ON SCHEMA public TO wishlist_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO wishlist_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO wishlist_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT ON TABLES TO wishlist_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO wishlist_backup;
ALTER ROLE wishlist_backup SET default_transaction_read_only = on;

COMMIT;
