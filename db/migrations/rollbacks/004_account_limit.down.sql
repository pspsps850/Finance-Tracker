-- Rollback for the account-limit schema (applied by server/src/db/migrate.js).
ALTER TABLE accounts DROP COLUMN limit_cents;
