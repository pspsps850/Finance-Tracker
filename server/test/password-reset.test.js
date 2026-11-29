import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import argon2 from '@node-rs/argon2';

process.env.NODE_ENV = 'test';
process.env.GMAIL_USER = '';
process.env.GMAIL_PASSWORD = '';
process.env.DEV_LOG_RESET = 'true';

const { default: request } = await import('supertest');
const { default: app } = await import('../src/app.js');
const { closePool, db, verifyConnection } = await import('../src/db/pool.js');
const { hashResetCode, verifyResetCode } = await import('../src/services/passwordReset.js');

const PASSWORD = 'old-password-123';
const NEW_PASSWORD = 'new-password-456';
const COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'ft_sid';
const createdEmails = new Set();
const originalWarn = console.warn;
let lastResetCode = null;

// The mailer prints codes to console.warn when GMAIL credentials are absent.
console.warn = (message, ...args) => {
  const match = /Password reset code for .*: (\d{6})/.exec(String(message));
  if (match) lastResetCode = match[1];
  originalWarn(message, ...args);
};

function uniqueEmail(label) {
  const email = `reset-test-${label}-${Date.now()}-${randomBytes(4).toString('hex')}@example.test`;
  createdEmails.add(email);
  return email;
}

async function insertUser({ email, verified = true }) {
  const passwordHash = await argon2.hash(PASSWORD);
  const [result] = await db.execute(
    `INSERT INTO users (email, password_hash, display_name, email_verified_at)
     VALUES (?, ?, 'Reset User', ?)`,
    [email, passwordHash, verified ? new Date() : null],
  );
  return result.insertId;
}

async function insertResetCode(userId, { code = '135790', minutes = 10, attempts = 0 } = {}) {
  await db.execute(
    `INSERT INTO password_resets (user_id, code_hash, expires_at, attempts)
     VALUES (?, ?, TIMESTAMPADD(MINUTE, ?, NOW()), ?)`,
    [userId, await hashResetCode(code), minutes, attempts],
  );
  return code;
}

async function createSession(userId) {
  const token = randomBytes(32).toString('base64url');
  await db.execute(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES (?, ?, TIMESTAMPADD(DAY, 1, NOW()))`,
    [userId, createHash('sha256').update(token).digest('hex')],
  );
  return token;
}

before(async () => {
  await verifyConnection();
});

after(async () => {
  console.warn = originalWarn;

  for (const email of createdEmails) {
    await db.execute(
      'DELETE FROM password_resets WHERE user_id IN (SELECT id FROM users WHERE email = ?)',
      [email],
    );
    await db.execute('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = ?)', [
      email,
    ]);
    await db.execute('DELETE FROM users WHERE email = ?', [email]);
  }

  await closePool();
});

test('forgot-password stays generic for an unknown email', async () => {
  lastResetCode = null;
  const email = uniqueEmail('unknown');

  const response = await request(app).post('/api/auth/forgot-password').send({ email });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { sent: true });
  assert.equal(lastResetCode, null);
});

test('forgot-password validates the email', async () => {
  const response = await request(app)
    .post('/api/auth/forgot-password')
    .send({ email: 'not-an-email' });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'invalid_input');
  assert.ok(response.body.error.fields.email);
});

test('forgot-password stores only an argon2 hash of the issued code', async () => {
  lastResetCode = null;
  const email = uniqueEmail('issue');
  const userId = await insertUser({ email });

  const response = await request(app).post('/api/auth/forgot-password').send({ email });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { sent: true });
  assert.match(lastResetCode, /^\d{6}$/);

  const [rows] = await db.execute('SELECT code_hash FROM password_resets WHERE user_id = ?', [
    userId,
  ]);
  assert.equal(rows.length, 1);
  assert.match(rows[0].code_hash, /^\$argon2/);
  assert.notEqual(rows[0].code_hash, lastResetCode);
  assert.equal(await verifyResetCode(rows[0].code_hash, lastResetCode), true);
  assert.match(await hashResetCode(lastResetCode), /^\$argon2/);
});

test('reset-password changes the password, revokes sessions, and marks the code used', async () => {
  lastResetCode = null;
  const email = uniqueEmail('success');
  const userId = await insertUser({ email });
  const sessionToken = await createSession(userId);
  const cookie = `${COOKIE_NAME}=${sessionToken}`;

  const before = await request(app).get('/api/auth/me').set('Cookie', cookie);
  assert.equal(before.status, 200);

  const requestReset = await request(app).post('/api/auth/forgot-password').send({ email });
  assert.equal(requestReset.status, 200);
  const code = lastResetCode;
  assert.match(code, /^\d{6}$/);

  const reset = await request(app)
    .post('/api/auth/reset-password')
    .send({ email, code, password: NEW_PASSWORD });

  assert.equal(reset.status, 200);
  assert.deepEqual(reset.body, { reset: true });

  const [rows] = await db.execute('SELECT code_hash, used_at FROM password_resets WHERE user_id = ?', [
    userId,
  ]);
  assert.equal(rows.length, 1);
  assert.ok(rows[0].used_at);
  assert.equal(await verifyResetCode(rows[0].code_hash, code), true);

  const afterReset = await request(app).get('/api/auth/me').set('Cookie', cookie);
  assert.equal(afterReset.status, 401);

  const newLogin = await request(app)
    .post('/api/auth/login')
    .send({ email, password: NEW_PASSWORD });
  assert.equal(newLogin.status, 200);

  const oldLogin = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
  assert.equal(oldLogin.status, 401);

  const reuse = await request(app)
    .post('/api/auth/reset-password')
    .send({ email, code, password: NEW_PASSWORD });
  assert.equal(reuse.status, 400);
  assert.ok(['code_expired', 'invalid_code'].includes(reuse.body.error.code));
});

test('reset-password rejects an expired code', async () => {
  const email = uniqueEmail('expired');
  const userId = await insertUser({ email });
  const code = await insertResetCode(userId, { minutes: -1 });

  const response = await request(app)
    .post('/api/auth/reset-password')
    .send({ email, code, password: NEW_PASSWORD });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'code_expired');
});

test('reset-password blocks the correct code after five wrong attempts', async () => {
  const email = uniqueEmail('attempts');
  const userId = await insertUser({ email });
  const code = await insertResetCode(userId, { code: '246810' });

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await request(app)
      .post('/api/auth/reset-password')
      .send({ email, code: '000000', password: NEW_PASSWORD });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'invalid_code');
  }

  const [rows] = await db.execute('SELECT attempts FROM password_resets WHERE user_id = ?', [userId]);
  assert.equal(rows[0].attempts, 5);

  const blocked = await request(app)
    .post('/api/auth/reset-password')
    .send({ email, code, password: NEW_PASSWORD });

  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'too_many_attempts');
});

test('reset-password validates the code and password', async () => {
  const response = await request(app).post('/api/auth/reset-password').send({
    email: uniqueEmail('validation'),
    code: 'not-six-digits',
    password: 'short',
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'invalid_input');
  assert.ok(response.body.error.fields.code);
  assert.ok(response.body.error.fields.password);
});