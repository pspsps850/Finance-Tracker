import { test } from 'node:test';
import assert from 'node:assert/strict';

test('pool queueLimit honors a positive DB_QUEUE_LIMIT override', async () => {
  process.env.DB_QUEUE_LIMIT = '7';

  try {
    const { db, closePool } = await import('../src/db/pool.js?override=1');
    assert.equal(db.pool.config.queueLimit, 7);
    await closePool();
  } finally {
    delete process.env.DB_QUEUE_LIMIT;
  }
});

test('pool queueLimit falls back to 100 for non-positive DB_QUEUE_LIMIT', async () => {
  process.env.DB_QUEUE_LIMIT = '0';

  try {
    const { db, closePool } = await import('../src/db/pool.js?fallback=1');
    assert.equal(db.pool.config.queueLimit, 100);
    await closePool();
  } finally {
    delete process.env.DB_QUEUE_LIMIT;
  }
});
