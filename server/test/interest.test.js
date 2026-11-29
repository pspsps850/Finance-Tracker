import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import app from '../src/app.js';
import { closePool, db, verifyConnection } from '../src/db/pool.js';
import { ensureInterestSchema } from '../src/db/migrate.js';
import { dateKey } from '../src/services/interest.js';
import { monthRange } from '../src/lib/dates.js';

const COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'ft_sid';
const suffix = `${Date.now()}-${randomBytes(4).toString('hex')}`;
const email = `interest-owner-${suffix}@example.test`;
const state = {};

function client(cookie) {
  return {
    get: (path) => request(app).get(path).set('Cookie', cookie),
    post: (path, body) => request(app).post(path).set('Cookie', cookie).send(body),
  };
}

async function createUser() {
  const [result] = await db.execute(
    `INSERT INTO users (email, password_hash, display_name, email_verified_at)
     VALUES (?, ?, 'Interest Test', NOW())`,
    [email, 'not-a-real-password-hash'],
  );

  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');

  await db.execute(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES (?, ?, TIMESTAMPADD(DAY, 1, NOW()))`,
    [result.insertId, tokenHash],
  );

  return { id: result.insertId, cookie: `${COOKIE_NAME}=${token}` };
}

async function deleteUserData(userId) {
  await db.execute('DELETE FROM interest_rates WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM sessions WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM transactions WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM goal_allocations WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM goals WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM budgets WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM subscriptions WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM debts WHERE user_id = ?', [userId]);
  await db.execute('UPDATE categories SET parent_id = NULL WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM categories WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM accounts WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM users WHERE id = ?', [userId]);
}

async function createAccount(body) {
  const response = await state.owner.post('/api/accounts', body);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body;
}

async function backdate(accountId, interval, unit) {
  await db.execute(
    `UPDATE accounts SET created_at = DATE_SUB(CURDATE(), INTERVAL ${interval} ${unit}) WHERE id = ?`,
    [accountId],
  );
  await db.execute(
    `UPDATE interest_rates SET effective_from = DATE_SUB(CURDATE(), INTERVAL ${interval} ${unit})
      WHERE account_id = ?`,
    [accountId],
  );
}

async function interestTransactions(accountId) {
  const response = await state.owner.get(
    `/api/transactions?account_id=${accountId}&page_size=100`,
  );
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body.items.filter((tx) => tx.description === 'Interest earned');
}

before(async () => {
  await verifyConnection();
  await ensureInterestSchema();
  const user = await createUser();
  state.userId = user.id;
  state.owner = client(user.cookie);
});

after(async () => {
  await deleteUserData(state.userId);
  await closePool();
});

test('posts daily interest labeled Interest earned', async () => {
  const account = await createAccount({
    name: 'Maribank',
    type: 'asset',
    subtype: 'savings',
    opening_balance_cents: 1_000_000,
    interest_rate_bps: 325,
    accrual_frequency: 'daily',
  });
  assert.equal(account.interest_rate_bps, 325);
  assert.equal(account.accrual_frequency, 'daily');

  await backdate(account.id, 3, 'DAY');
  const interest = await interestTransactions(account.id);

  assert.equal(interest.length, 3);
  assert.deepEqual(interest.map((tx) => tx.amount_cents), [89, 89, 89]);
  assert.ok(interest.every((tx) => tx.category_name === 'Interest earned'));

  const accounts = await state.owner.get('/api/accounts');
  const updated = accounts.body.find((item) => item.id === account.id);
  assert.equal(updated.balance_cents, 1_000_000 + 267);

  assert.equal((await interestTransactions(account.id)).length, 3);
});

test('posts monthly interest on month-end dates', async () => {
  const account = await createAccount({
    name: 'Monthly Saver',
    type: 'asset',
    subtype: 'savings',
    opening_balance_cents: 1_000_000,
    interest_rate_bps: 1200,
    accrual_frequency: 'monthly',
  });

  await backdate(account.id, 2, 'MONTH');
  const interest = await interestTransactions(account.id);

  assert.ok(interest.length >= 2);
  assert.ok(interest.every((tx) => tx.description === 'Interest earned'));
  assert.ok(interest.every((tx) => {
    const key = dateKey(new Date(tx.occurred_at));
    return key === monthRange(key.slice(0, 7)).end;
  }));
  assert.equal(interest.at(-1).amount_cents, 10_000);
});

test('does not post interest for an account without a rate', async () => {
  const account = await createAccount({
    name: 'Plain Wallet',
    type: 'asset',
    subtype: 'cash',
    opening_balance_cents: 500_000,
  });

  await backdate(account.id, 3, 'DAY');
  assert.equal((await interestTransactions(account.id)).length, 0);
});
