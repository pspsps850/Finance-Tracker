import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.GMAIL_USER = '';
delete process.env.GMAIL_PASSWORD;
delete process.env.NODE_ENV;
delete process.env.DEV_LOG_OTP;

const { sendOtpEmail } = await import('../src/services/mailer.js');

function captureWarnings(fn) {
  const lines = [];
  const original = console.warn;
  console.warn = (message) => lines.push(message);

  return Promise.resolve()
    .then(fn)
    .finally(() => {
      console.warn = original;
    })
    .then(() => lines);
}

test('OTP code is suppressed from logs unless DEV_LOG_OTP=true', async () => {
  const lines = await captureWarnings(() =>
    sendOtpEmail({ to: 'dummy@example.test', code: '123456' }),
  );

  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /123456/);
  assert.match(lines[0], /DEV_LOG_OTP=true/);
});

test('OTP code is printed when DEV_LOG_OTP=true', async () => {
  process.env.DEV_LOG_OTP = 'true';

  try {
    const lines = await captureWarnings(() =>
      sendOtpEmail({ to: 'dummy@example.test', code: '654321' }),
    );

    assert.equal(lines.length, 1);
    assert.match(lines.join('\n'), /654321/);
  } finally {
    delete process.env.DEV_LOG_OTP;
  }
});

test('missing credentials fail closed in production even with DEV_LOG_OTP enabled', async () => {
  process.env.NODE_ENV = 'production';
  process.env.DEV_LOG_OTP = 'true';

  try {
    await assert.rejects(
      sendOtpEmail({ to: 'dummy@example.test', code: '222222' }),
      /Gmail credentials are not configured/,
    );
  } finally {
    delete process.env.NODE_ENV;
    delete process.env.DEV_LOG_OTP;
  }
});

test('missing credentials still fail closed in production', async () => {
  process.env.NODE_ENV = 'production';

  try {
    await assert.rejects(
      sendOtpEmail({ to: 'dummy@example.test', code: '111111' }),
      /Gmail credentials are not configured/,
    );
  } finally {
    delete process.env.NODE_ENV;
  }
});
