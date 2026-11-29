import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interestForPeriod } from '../src/services/interest.js';

test('accrues daily interest from annual basis points', () => {
  assert.equal(interestForPeriod(1_000_000, 325, 'daily'), 89);
});

test('accrues monthly interest from annual basis points', () => {
  assert.equal(interestForPeriod(1_000_000, 1200, 'monthly'), 10_000);
});

test('rounds half up to whole cents', () => {
  assert.equal(interestForPeriod(5, 12000, 'monthly'), 1);
});

test('returns zero for non-positive balances or rates', () => {
  assert.equal(interestForPeriod(0, 325, 'daily'), 0);
  assert.equal(interestForPeriod(1_000_000, 0, 'daily'), 0);
  assert.equal(interestForPeriod(-100, 325, 'daily'), 0);
});

test('uses the configured day count', () => {
  assert.equal(interestForPeriod(1_000_000, 365, 'daily', 360), 101);
});
