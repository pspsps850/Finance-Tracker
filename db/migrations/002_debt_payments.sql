-- Links an atomic two-leg ledger transfer to the debt it pays off, so deleting
-- the transfer can restore the debt balance. One row per transfer group.
CREATE TABLE IF NOT EXISTS debt_payments (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
