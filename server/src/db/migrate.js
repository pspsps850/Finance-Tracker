import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closePool, db, verifyConnection } from './pool.js';

const migrationsDir = new URL('../../../db/migrations/', import.meta.url);

const ledgerSql = `CREATE TABLE IF NOT EXISTS schema_migrations (
  filename VARCHAR(255) NOT NULL,
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (filename)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

// Deliberately small: migrations here are plain ';'-separated DDL with '--' comments.
function splitStatements(sql) {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

async function hasColumn(table, column) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS found FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return Number(rows[0].found) > 0;
}

async function hasIndex(table, index) {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS found FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index],
  );
  return Number(rows[0].found) > 0;
}

const CATEGORY_TYPES_CONSTRAINT = 'chk_categories_type';
const CATEGORY_TYPES_SQL =
  "'needs', 'wants', 'savings', 'income', 'interest', 'transfer', 'utilities', 'maintenance', 'others'";

export async function ensureCategoryTypesSchema() {
  const [rows] = await db.execute(
    `SELECT CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS
      WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ?`,
    [CATEGORY_TYPES_CONSTRAINT],
  );
  const clause = rows[0]?.CHECK_CLAUSE ?? null;
  if (clause?.includes("'utilities'")) return;

  // Drop before add: if the add fails, a retry sees no constraint and re-adds it.
  if (clause !== null) {
    await db.execute(`ALTER TABLE categories DROP CHECK ${CATEGORY_TYPES_CONSTRAINT}`);
  }
  await db.execute(
    `ALTER TABLE categories ADD CONSTRAINT ${CATEGORY_TYPES_CONSTRAINT}
      CHECK (type IN (${CATEGORY_TYPES_SQL}))`,
  );
}

export async function ensureInterestSchema() {
  if (!(await hasColumn('interest_rates', 'accrual_frequency'))) {
    await db.execute(
      "ALTER TABLE interest_rates ADD COLUMN accrual_frequency ENUM('daily','monthly') NOT NULL DEFAULT 'daily'",
    );
  }

  if (!(await hasColumn('transactions', 'interest_period'))) {
    await db.execute('ALTER TABLE transactions ADD COLUMN interest_period DATE NULL');
  }

  if (!(await hasIndex('transactions', 'uk_tx_interest_period'))) {
    await db.execute(
      'ALTER TABLE transactions ADD UNIQUE KEY uk_tx_interest_period (account_id, interest_period)',
    );
  }
}

export async function ensureAccountLimitSchema() {
  if (!(await hasColumn('accounts', 'limit_cents'))) {
    await db.execute(
      'ALTER TABLE accounts ADD COLUMN limit_cents BIGINT NULL AFTER opening_balance_cents',
    );
  }
}

const DEBT_PAYMENTS_SQL = `CREATE TABLE IF NOT EXISTS debt_payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  debt_id BIGINT UNSIGNED NOT NULL,
  amount_cents BIGINT NOT NULL,
  transfer_group_id CHAR(36) NOT NULL,
  occurred_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_debt_payments_group (transfer_group_id),
  KEY idx_debt_payments_debt (debt_id, deleted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

export async function ensureDebtPaymentsSchema() {
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS found FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    ['debt_payments'],
  );

  if (Number(rows[0].found) === 0) {
    await db.query(DEBT_PAYMENTS_SQL);
  }
}

async function run() {
  await verifyConnection();
  await db.query(ledgerSql);

  const files = (await readdir(migrationsDir))
    .filter((name) => name.endsWith('.sql'))
    .sort();

  for (const filename of files) {
    const [applied] = await db.execute('SELECT filename FROM schema_migrations WHERE filename = ?', [
      filename,
    ]);

    if (applied.length) {
      console.log(`skip ${filename} (already applied)`);
      continue;
    }

    const sql = await readFile(new URL(filename, migrationsDir), 'utf8');

    // DDL implicitly commits in MySQL, so a mid-file failure can leave partial
    // changes. Migrations must therefore be idempotent and safe to re-run.
    for (const statement of splitStatements(sql)) {
      await db.query(statement);
    }

    await db.execute('INSERT INTO schema_migrations (filename) VALUES (?)', [filename]);
    console.log(`applied ${filename}`);
  }

  await ensureInterestSchema();
  console.log('Interest accrual schema ready');

  await ensureCategoryTypesSchema();
  console.log('Category types constraint ready');

  await ensureAccountLimitSchema();
  console.log('Account limit schema ready');

  await ensureDebtPaymentsSchema();
  console.log('Debt payments schema ready');
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  try {
    await run();
    console.log('Migrations complete.');
  } catch (error) {
    console.error(`Migration failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
