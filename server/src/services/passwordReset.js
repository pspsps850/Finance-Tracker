import { randomInt } from 'node:crypto';
import argon2 from '@node-rs/argon2';
import { db } from '../db/pool.js';

const parsedTtl = Number.parseInt(process.env.RESET_OTP_TTL_MINUTES, 10);
export const resetOtpTtlMinutes = Number.isInteger(parsedTtl) && parsedTtl > 0 ? parsedTtl : 10;

export const RESET_MAX_ATTEMPTS = 5;

const RESEND_COOLDOWN_SECONDS = 60;

export function hashResetCode(code) {
  return argon2.hash(code);
}

export async function verifyResetCode(hash, code) {
  try {
    return await argon2.verify(hash, code);
  } catch {
    return false;
  }
}

function generateResetCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

// Returns null when the account does not exist or a code was issued recently.
// The caller must return the same response for both cases.
export async function issuePasswordReset(email) {
  const [rows] = await db.execute(
    'SELECT id, email FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1',
    [email],
  );
  const user = rows[0];
  if (!user) return null;

  const code = generateResetCode();
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [recent] = await connection.execute(
      `SELECT id FROM password_resets
        WHERE user_id = ? AND used_at IS NULL
          AND created_at > DATE_SUB(NOW(), INTERVAL ? SECOND)
        LIMIT 1`,
      [user.id, RESEND_COOLDOWN_SECONDS],
    );

    if (recent.length) {
      await connection.rollback();
      return null;
    }

    await connection.execute('DELETE FROM password_resets WHERE user_id = ?', [user.id]);
    await connection.execute(
      `INSERT INTO password_resets (user_id, code_hash, expires_at)
       VALUES (?, ?, TIMESTAMPADD(MINUTE, ?, NOW()))`,
      [user.id, await hashResetCode(code), resetOtpTtlMinutes],
    );

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return { code, email: user.email, userId: user.id };
}

export async function cancelPasswordReset(userId) {
  await db.execute('DELETE FROM password_resets WHERE user_id = ?', [userId]);
}

// Atomic single-use consumption: only one concurrent request can win.
export async function consumePasswordReset({ email, code, passwordHash }) {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT pr.id, pr.user_id, pr.code_hash, pr.attempts, pr.used_at,
              (pr.expires_at > NOW()) AS code_valid
         FROM password_resets pr
         JOIN users u ON u.id = pr.user_id
        WHERE u.email = ? AND u.deleted_at IS NULL
        ORDER BY pr.id DESC
        LIMIT 1
        FOR UPDATE`,
      [email],
    );
    const record = rows[0];

    if (!record) {
      await connection.rollback();
      return { ok: false, reason: 'not_found' };
    }

    if (record.used_at || !record.code_valid) {
      await connection.rollback();
      return { ok: false, reason: 'expired' };
    }

    if (record.attempts >= RESET_MAX_ATTEMPTS) {
      await connection.rollback();
      return { ok: false, reason: 'too_many_attempts' };
    }

    await connection.execute(
      'UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?',
      [record.id],
    );

    const valid = await verifyResetCode(record.code_hash, code);

    if (!valid) {
      await connection.commit();
      return { ok: false, reason: 'invalid' };
    }

    await connection.execute('UPDATE password_resets SET used_at = NOW() WHERE id = ?', [
      record.id,
    ]);
    await connection.execute('UPDATE users SET password_hash = ? WHERE id = ?', [
      passwordHash,
      record.user_id,
    ]);
    await connection.execute('DELETE FROM sessions WHERE user_id = ?', [record.user_id]);
    await connection.execute(
      'DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL',
      [record.user_id],
    );

    await connection.commit();
    return { ok: true };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
