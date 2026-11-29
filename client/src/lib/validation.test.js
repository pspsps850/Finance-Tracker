import { describe, expect, it } from 'vitest'
import {
  hasErrors,
  validateAccount,
  validateBudget,
  validateOtp,
  validatePayment,
  validateSubscription,
  validateTransaction,
} from './validation.js'

describe('validateTransaction', () => {
  const base = {
    kind: 'expense',
    account_id: '1',
    category_id: '2',
    amount: '25.00',
    occurred_at: '2026-10-29T10:00',
  }

  it('accepts a complete expense', () => {
    expect(validateTransaction(base)).toEqual({})
  })

  it('rejects a missing account and a zero amount', () => {
    const errors = validateTransaction({ ...base, account_id: '', amount: '0' })
    expect(errors.account_id).toBeTruthy()
    expect(errors.amount).toBeTruthy()
    expect(hasErrors(errors)).toBe(true)
  })

  it('rejects a transfer to the same account', () => {
    const errors = validateTransaction({
      ...base,
      kind: 'transfer',
      category_id: '',
      to_account_id: '1',
    })
    expect(errors.to_account_id).toBeTruthy()
  })

  it('accepts a transfer between different accounts', () => {
    const errors = validateTransaction({
      ...base,
      kind: 'transfer',
      category_id: '',
      to_account_id: '2',
    })
    expect(errors).toEqual({})
  })
})

describe('validateBudget', () => {
  it('requires a category, month, and positive limit', () => {
    expect(validateBudget({ category_id: '', month: '', limit: '0' })).toEqual({
      category_id: 'Choose a category.',
      month: 'Choose the budget month.',
      limit: 'Set a limit greater than zero.',
    })
    expect(validateBudget({ category_id: '3', month: '2026-10', limit: '9000' })).toEqual({})
  })
})

describe('validateSubscription', () => {
  const base = {
    name: 'Streaming',
    amount: '12.99',
    billing_cycle: 'yearly',
    next_due_date: '2026-11-15',
  }

  it('accepts a complete subscription with any billing cycle', () => {
    expect(validateSubscription(base)).toEqual({})
    expect(validateSubscription({ ...base, billing_cycle: 'weekly' })).toEqual({})
  })

  it('requires a billing cycle', () => {
    const errors = validateSubscription({ ...base, billing_cycle: '' })
    expect(errors.billing_cycle).toBe('Choose a billing cycle.')
    expect(hasErrors(errors)).toBe(true)
  })
})

describe('validatePayment', () => {
  it('accepts a positive amount and a source account', () => {
    expect(validatePayment({ amount: '250.00', from_account_id: '1' })).toEqual({})
  })

  it('rejects missing, zero, negative and invalid amounts', () => {
    for (const amount of ['', '0', '-1', 'abc']) {
      expect(validatePayment({ amount, from_account_id: '1' }).amount).toBe(
        'Enter an amount greater than zero.',
      )
    }
  })

  it('requires a source account', () => {
    const errors = validatePayment({ amount: '250.00', from_account_id: '' })
    expect(errors.from_account_id).toBe('Choose an account to pay from.')
    expect(hasErrors(errors)).toBe(true)
  })
})

describe('validateOtp', () => {
  it('only accepts six digits', () => {
    expect(validateOtp('123456')).toEqual({})
    expect(validateOtp('12345')).toHaveProperty('code')
    expect(validateOtp('12345a')).toHaveProperty('code')
  })
})

describe('validateAccount', () => {
  const base = {
    name: 'Savings',
    type: 'asset',
    subtype: 'savings',
    opening_balance: '0.00',
  }

  it('allows a blank rate and accepts rates from 0 to 100', () => {
    expect(validateAccount({ ...base, rate: '' })).toEqual({})
    expect(validateAccount({ ...base, rate: '0' })).toEqual({})
    expect(validateAccount({ ...base, rate: '3.25' })).toEqual({})
    expect(validateAccount({ ...base, rate: '100' })).toEqual({})
  })

  it('rejects out-of-range and non-numeric rates on assets', () => {
    for (const rate of ['-1', '101', 'abc']) {
      expect(validateAccount({ ...base, rate }).rate).toBe('Enter a rate from 0 to 100.')
    }
  })

  it('ignores the rate on liabilities', () => {
    expect(validateAccount({ ...base, type: 'liability', rate: '999' })).toEqual({})
  })

  it('rejects a non-positive or invalid limit on liabilities', () => {
    for (const limit of ['0', '-5', 'abc']) {
      expect(validateAccount({ ...base, type: 'liability', limit }).limit).toBe(
        'Set a limit greater than zero.',
      )
    }
  })

  it('allows a blank or positive limit on liabilities and ignores the limit on assets', () => {
    expect(validateAccount({ ...base, type: 'liability', limit: '' })).toEqual({})
    expect(validateAccount({ ...base, type: 'liability', limit: '20000.00' })).toEqual({})
    expect(validateAccount({ ...base, limit: '0' })).toEqual({})
  })
})
