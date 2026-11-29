import { db } from '../db/pool.js';
import { addDays, monthRange, todayKey } from '../lib/dates.js';

export const INTEREST_DESCRIPTION = 'Interest earned';

function toBigInt(value) {
  if (typeof value === 'bigint') return value;
  return BigInt(Math.trunc(Number(value)));
}

export function dateKey(value) {
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
}

export function interestForPeriod(balanceCents, rateBps, frequency, dayCount = 365) {
  const balance = toBigInt(balanceCents);
  const rate = toBigInt(rateBps);

  if (balance <= 0n || rate <= 0n) return 0;

  const divisor = frequency === 'monthly' ? 12 : Number(dayCount) || 365;
  const numerator = balance * rate;
  const denominator = 10000n * toBigInt(divisor);

  return Number((2n * numerator + denominator) / (2n * denominator));
}

function datesSince(startDate, today) {
  const dates = [];
  for (let date = startDate; date < today; date = addDays(date, 1)) dates.push(date);
  return dates;
}

function rateForDate(rates, date) {
  let match = null;
  for (const rate of rates) {
    const from = dateKey(rate.effective_from);
    const to = rate.effective_to ? dateKey(rate.effective_to) : null;
    if (from > date || (to && to < date)) continue;
    if (!match || from > dateKey(match.effective_from)) match = rate;
  }
  return match;
}

async function interestCategoryId(executor, userId) {
  const [rows] = await executor.execute(
    `SELECT id FROM categories
      WHERE user_id = ? AND LOWER(name) = 'interest earned' AND deleted_at IS NULL
      ORDER BY id LIMIT 1`,
    [userId],
  );
  if (rows.length) return rows[0].id;

  const [result] = await executor.execute(
    `INSERT INTO categories (user_id, name, type, color, is_active)
     VALUES (?, 'Interest earned', 'income', '#1f6b4a', 1)`,
    [userId],
  );
  return result.insertId;
}

async function accrue(executor, userId) {
  const today = todayKey();
  const [accounts] = await executor.execute(
    `SELECT a.id, a.opening_balance_cents, DATE_FORMAT(a.created_at, '%Y-%m-%d') AS created_date,
            a.currency, r.annual_rate_bps, r.day_count, r.accrual_frequency,
            DATE_FORMAT(r.effective_from, '%Y-%m-%d') AS effective_from,
            DATE_FORMAT(r.effective_to, '%Y-%m-%d') AS effective_to
       FROM accounts a
       JOIN interest_rates r ON r.account_id = a.id AND r.user_id = a.user_id
      WHERE a.user_id = ? AND a.deleted_at IS NULL AND a.is_active = 1
        AND a.type = 'asset' AND r.annual_rate_bps > 0
      ORDER BY a.id, r.effective_from`,
    [userId],
  );

  if (!accounts.length) return;

  const byAccount = new Map();
  for (const row of accounts) {
    if (!byAccount.has(row.id)) byAccount.set(row.id, { account: row, rates: [] });
    byAccount.get(row.id).rates.push(row);
  }

  let categoryId = null;

  for (const { account, rates } of byAccount.values()) {
    const [transactions] = await executor.execute(
      `SELECT amount_cents, DATE_FORMAT(occurred_at, '%Y-%m-%d') AS occurred_date FROM transactions
        WHERE account_id = ? AND user_id = ? AND deleted_at IS NULL
        ORDER BY occurred_at`,
      [account.id, userId],
    );

    for (const date of datesSince(account.created_date, today)) {
      const rate = rateForDate(rates, date);
      if (!rate) continue;

      const frequency = rate.accrual_frequency === 'monthly' ? 'monthly' : 'daily';
      if (frequency === 'monthly' && date !== monthRange(date.slice(0, 7)).end) continue;

      const amount = interestForPeriod(
        toBigInt(account.opening_balance_cents) +
          transactions
            .filter((tx) => tx.occurred_date < date)
            .reduce((sum, tx) => sum + toBigInt(tx.amount_cents), 0n),
        rate.annual_rate_bps,
        frequency,
        rate.day_count,
      );
      if (amount <= 0) continue;

      if (categoryId === null) categoryId = await interestCategoryId(executor, userId);

      await executor.execute(
        `INSERT INTO transactions
           (user_id, account_id, category_id, amount_cents, currency,
            occurred_at, description, interest_period, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE interest_period = interest_period`,
        [
          userId,
          account.id,
          categoryId,
          amount,
          account.currency || 'PHP',
          `${date} 00:00:00`,
          INTEREST_DESCRIPTION,
          date,
        ],
      );
    }
  }
}

export async function accrueInterestForUser(userId) {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();
    await accrue(connection, userId);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export function accrueInterestMiddleware(req, _res, next) {
  accrueInterestForUser(req.user.id).then(() => next(), next);
}
