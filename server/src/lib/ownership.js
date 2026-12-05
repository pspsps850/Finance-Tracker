import { db } from '../db/pool.js';
import { AppError } from '../middleware/error.js';

export async function requireAccount(
  id,
  userId,
  { type, activeOnly = false, field = 'account_id', message, executor = db } = {},
) {
  const [rows] = await executor.execute(
    'SELECT id, type, is_active FROM accounts WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
    [id, userId],
  );

  if (!rows.length) {
    const msg =
      message ?? (activeOnly && type ? `Choose an active ${type} account.` : 'Choose a valid account.');
    throw new AppError(400, 'invalid_input', msg, { [field]: msg });
  }

  const account = rows[0];

  if (type && account.type !== type) {
    const msg =
      message ?? (activeOnly ? `Choose an active ${type} account.` : `Choose a ${type} account.`);
    throw new AppError(400, 'invalid_input', msg, { [field]: msg });
  }

  if (activeOnly && !account.is_active) {
    const msg = message ?? (type ? `Choose an active ${type} account.` : 'Choose an active account.');
    throw new AppError(400, 'invalid_input', msg, { [field]: msg });
  }

  return account;
}

export async function requireCategory(id, userId, { field = 'category_id', executor = db } = {}) {
  if (id === null || id === undefined) return;

  const [rows] = await executor.execute(
    'SELECT id FROM categories WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1',
    [id, userId],
  );

  if (!rows.length) {
    throw new AppError(400, 'invalid_input', 'Choose a valid category.', {
      [field]: 'Choose a valid category.',
    });
  }
}
