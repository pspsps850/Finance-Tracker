-- Rollback for the interest-accrual schema (applied by server/src/db/migrate.js).
ALTER TABLE transactions DROP INDEX uk_tx_interest_period;
ALTER TABLE transactions DROP COLUMN interest_period;
ALTER TABLE interest_rates DROP COLUMN accrual_frequency;
