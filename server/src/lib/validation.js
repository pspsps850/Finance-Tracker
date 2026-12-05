import { z } from 'zod';
import { toMysqlDateTime } from './dates.js';
import { AppError } from '../middleware/error.js';

export const MAX_CENTS = 1e15;
export const MAX_DB_ID = 2_147_483_647;

export function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= MAX_DB_ID ? id : null;
}

export function requireParamId(value, message) {
  const id = parseId(value);
  if (!id) throw new AppError(404, 'not_found', message);
  return id;
}

export function idSchema(message = 'Choose a valid record.') {
  return z
    .number()
    .int('Use a whole number.')
    .positive(message)
    .max(MAX_DB_ID, message);
}

export function positiveCentsSchema(message = 'Enter an amount greater than zero.') {
  return z
    .number()
    .int('Use whole cents.')
    .positive(message)
    .max(MAX_CENTS, 'That amount is too large.');
}

export function nonNegativeCentsSchema(message = 'Enter an amount of zero or more.') {
  return z
    .number()
    .int('Use whole cents.')
    .min(0, message)
    .max(MAX_CENTS, 'That amount is too large.');
}

export function signedCentsSchema(message = 'That amount is too large.') {
  return z
    .number()
    .int('Use whole cents.')
    .min(-MAX_CENTS, message)
    .max(MAX_CENTS, message);
}

export const boolFlagSchema = z.union([z.boolean(), z.literal(0), z.literal(1)]);

export const occurredAtSchema = z
  .string()
  .trim()
  .min(1, 'Choose when it happened.')
  .refine((value) => toMysqlDateTime(value) !== null, 'Enter a valid date and time.');

export function hasAnyField(values) {
  return Object.values(values).some((value) => value !== undefined);
}
