import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../../middleware/error.js';
import { requireAccount, requireCategory } from '../ownership.js';
import {
  MAX_CENTS,
  MAX_DB_ID,
  boolFlagSchema,
  hasAnyField,
  idSchema,
  nonNegativeCentsSchema,
  occurredAtSchema,
  parseId,
  positiveCentsSchema,
  requireParamId,
  signedCentsSchema,
} from '../validation.js';

test('parseId and requireParamId validate positive 32-bit integer IDs', () => {
  assert.equal(parseId('1'), 1);
  assert.equal(parseId(String(MAX_DB_ID)), MAX_DB_ID);
  assert.equal(parseId('0'), null);
  assert.equal(parseId('-5'), null);
  assert.equal(parseId('1.5'), null);
  assert.equal(parseId('abc'), null);
  assert.equal(parseId(String(MAX_DB_ID + 1)), null);

  assert.equal(requireParamId('42', 'Account not found.'), 42);
  assert.throws(
    () => requireParamId('0', 'Account not found.'),
    (err) => err instanceof AppError && err.status === 404 && err.code === 'not_found' && err.message === 'Account not found.',
  );
  assert.throws(
    () => requireParamId(String(MAX_DB_ID + 1), 'Account not found.'),
    (err) => err instanceof AppError && err.status === 404,
  );
});

test('Zod validation schemas enforce ID, cents, flag, date, and non-empty update bounds', () => {
  const id = idSchema('Choose a valid category.');
  assert.equal(id.safeParse(1).success, true);
  assert.equal(id.safeParse(MAX_DB_ID).success, true);
  assert.equal(id.safeParse(0).success, false);
  assert.equal(id.safeParse(MAX_DB_ID + 1).success, false);

  const pos = positiveCentsSchema();
  assert.equal(pos.safeParse(1).success, true);
  assert.equal(pos.safeParse(MAX_CENTS).success, true);
  assert.equal(pos.safeParse(0).success, false);
  assert.equal(pos.safeParse(MAX_CENTS + 1).success, false);
  assert.equal(pos.safeParse(1.25).success, false);

  const nonNeg = nonNegativeCentsSchema();
  assert.equal(nonNeg.safeParse(0).success, true);
  assert.equal(nonNeg.safeParse(-1).success, false);
  assert.equal(nonNeg.safeParse(MAX_CENTS + 1).success, false);

  const signed = signedCentsSchema();
  assert.equal(signed.safeParse(-MAX_CENTS).success, true);
  assert.equal(signed.safeParse(MAX_CENTS).success, true);
  assert.equal(signed.safeParse(-MAX_CENTS - 1).success, false);
  assert.equal(signed.safeParse(MAX_CENTS + 1).success, false);

  assert.equal(boolFlagSchema.safeParse(true).success, true);
  assert.equal(boolFlagSchema.safeParse(0).success, true);
  assert.equal(boolFlagSchema.safeParse(2).success, false);

  assert.equal(occurredAtSchema.safeParse('2026-12-05').success, true);
  assert.equal(occurredAtSchema.safeParse('not-a-date').success, false);

  assert.equal(hasAnyField({ a: undefined, b: 1 }), true);
  assert.equal(hasAnyField({ a: undefined }), false);
});

test('requireAccount enforces ownership, type, and active status', async () => {
  const calls = [];
  const makeExecutor = (rows) => ({
    async execute(sql, params) {
      calls.push({ sql, params });
      return [rows];
    },
  });

  const found = await requireAccount(10, 7, { executor: makeExecutor([{ id: 10, type: 'asset', is_active: 1 }]) });
  assert.equal(found.id, 10);
  assert.match(calls[0].sql, /user_id = \? AND deleted_at IS NULL/);
  assert.deepEqual(calls[0].params, [10, 7]);

  await assert.rejects(
    () => requireAccount(10, 99, { executor: makeExecutor([]) }),
    (err) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.code === 'invalid_input' &&
      err.fields?.account_id === 'Choose a valid account.',
  );

  await assert.rejects(
    () => requireAccount(10, 7, { type: 'liability', executor: makeExecutor([{ id: 10, type: 'asset', is_active: 1 }]) }),
    (err) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.fields?.account_id === 'Choose a liability account.',
  );

  await assert.rejects(
    () =>
      requireAccount(10, 7, {
        type: 'asset',
        activeOnly: true,
        field: 'from_account_id',
        executor: makeExecutor([{ id: 10, type: 'asset', is_active: 0 }]),
      }),
    (err) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.fields?.from_account_id === 'Choose an active asset account.',
  );
});

test('requireCategory skips nullish IDs and enforces ownership otherwise', async () => {
  let executed = false;
  const mockExecutor = (rows) => ({
    async execute() {
      executed = true;
      return [rows];
    },
  });

  await requireCategory(null, 7, { executor: mockExecutor([]) });
  await requireCategory(undefined, 7, { executor: mockExecutor([]) });
  assert.equal(executed, false);

  await requireCategory(5, 7, { executor: mockExecutor([{ id: 5 }]) });
  assert.equal(executed, true);

  await assert.rejects(
    () => requireCategory(5, 99, { executor: mockExecutor([]) }),
    (err) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.code === 'invalid_input' &&
      err.fields?.category_id === 'Choose a valid category.',
  );
});
