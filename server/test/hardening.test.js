import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../src/app.js';
import { clearSessionCookie } from '../src/services/session.js';
import { closePool, db } from '../src/db/pool.js';

after(async () => {
  await closePool();
});

test('pool queue limit is bounded by default', () => {
  assert.equal(db.pool.config.queueLimit, 100);
});

test('API responses carry CSP and no-store, and omit HSTS on plaintext', async () => {
  const response = await request(app).get('/api/health');

  assert.equal(response.status, 200);
  assert.match(response.headers['content-security-policy'] || '', /default-src 'none'/);
  assert.match(response.headers['content-security-policy'] || '', /frame-ancestors 'none'/);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['strict-transport-security'], undefined);
});

test('API responses carry baseline security headers', async () => {
  const response = await request(app).get('/api/health');

  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['x-frame-options'], 'DENY');
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
  assert.equal(response.headers['x-powered-by'], undefined);
});

test('API responses carry HSTS when the request is secure', async () => {
  const previousTrustProxy = process.env.TRUST_PROXY;
  const originalWarn = console.warn;
  process.env.TRUST_PROXY = 'true';
  console.warn = () => {};

  try {
    const { default: secureApp } = await import('../src/app.js?secure=1');
    const response = await request(secureApp)
      .get('/api/health')
      .set('X-Forwarded-Proto', 'https');

    assert.equal(response.status, 200);
    assert.match(response.headers['strict-transport-security'] || '', /max-age=31536000/);
  } finally {
    console.warn = originalWarn;
    if (previousTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = previousTrustProxy;
  }
});

test('logout without a session token does not emit a cookie deletion', async () => {
  const response = await request(app).post('/api/auth/logout');

  assert.equal(response.status, 204);
  assert.equal(response.headers['set-cookie'], undefined);
});

function fakeResponse() {
  return {
    cookies: [],
    clearCookie(name, options) {
      this.cookies.push({ name, options });
    },
  };
}

function withEnv(values, fn) {
  const saved = {};

  for (const [key, value] of Object.entries(values)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('logout with a session token emits a cookie deletion', async () => {
  const originalError = console.error;
  const cookieName = process.env.SESSION_COOKIE_NAME || 'ft_sid';
  console.error = () => {};

  try {
    const response = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `${cookieName}=dummy-token`);

    assert.equal(response.status, 204);
    assert.ok(Array.isArray(response.headers['set-cookie']));
    assert.match(response.headers['set-cookie'][0], new RegExp(`${cookieName}=;`));
  } finally {
    console.error = originalError;
  }
});

test('session cookie Secure follows COOKIE_SECURE and NODE_ENV policy', () => {
  const cases = [
    [{ NODE_ENV: undefined, COOKIE_SECURE: undefined }, false],
    [{ NODE_ENV: 'development', COOKIE_SECURE: undefined }, false],
    [{ NODE_ENV: 'test', COOKIE_SECURE: undefined }, false],
    [{ NODE_ENV: 'staging', COOKIE_SECURE: undefined }, true],
    [{ NODE_ENV: 'production', COOKIE_SECURE: undefined }, true],
    [{ NODE_ENV: 'development', COOKIE_SECURE: 'true' }, true],
    [{ NODE_ENV: 'production', COOKIE_SECURE: 'false' }, false],
  ];

  for (const [env, expected] of cases) {
    withEnv(env, () => {
      const res = fakeResponse();
      clearSessionCookie(res);

      assert.equal(res.cookies.length, 1);
      assert.equal(res.cookies[0].options.secure, expected, JSON.stringify(env));
      assert.equal(res.cookies[0].options.httpOnly, true);
      assert.equal(res.cookies[0].options.sameSite, 'lax');
      assert.equal(res.cookies[0].options.maxAge, undefined);
    });
  }
});
