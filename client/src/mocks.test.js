import { beforeEach, describe, expect, it } from 'vitest'
import { mockRequest, resetDemo } from './mocks.js'
import { DEMO_EMAIL, DEMO_OTP, DEMO_PASSWORD } from './lib/demo.js'
import { ApiError } from './lib/errors.js'

async function login(email = DEMO_EMAIL, password = DEMO_PASSWORD) {
  return mockRequest('POST', '/auth/login', { email, password })
}

async function allTransactions(accountId) {
  const transactions = []
  let page = 1
  let total = 0
  do {
    const result = await mockRequest(
      'GET',
      `/transactions?account_id=${accountId}&page_size=100&page=${page}`,
    )
    total = result.total
    transactions.push(...result.items)
    page += 1
  } while (transactions.length < total)
  return transactions
}

describe('demo backend', () => {
  beforeEach(() => {
    resetDemo()
  })

  it('signs the demo user in and returns a scoped session', async () => {
    const { user } = await login()
    expect(user.email).toBe(DEMO_EMAIL)
    expect(user).not.toHaveProperty('password')
    expect(user).not.toHaveProperty('otp_hash')

    const session = await mockRequest('GET', '/auth/me')
    expect(session.user.email).toBe(DEMO_EMAIL)
  })

  it('rejects a wrong password with a 401', async () => {
    await expect(login(DEMO_EMAIL, 'wrong-password')).rejects.toMatchObject({
      status: 401,
      code: 'invalid_credentials',
    })
  })

  it('requires a session for ledger routes', async () => {
    await expect(mockRequest('GET', '/accounts')).rejects.toBeInstanceOf(ApiError)
    await expect(mockRequest('GET', '/accounts')).rejects.toMatchObject({ status: 401 })
  })

  it('registers, verifies the OTP, and starts a session', async () => {
    const email = 'new@example.test'
    const registered = await mockRequest('POST', '/auth/register', {
      email,
      password: 'password123',
      display_name: 'New Saver',
    })
    expect(registered).toEqual({ status: 'otp_required', email })

    await expect(
      mockRequest('POST', '/auth/verify-otp', { email, code: '000000' }),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_code' })

    const { user } = await mockRequest('POST', '/auth/verify-otp', { email, code: DEMO_OTP })
    expect(user.display_name).toBe('New Saver')

    const session = await mockRequest('GET', '/auth/me')
    expect(session.user.email).toBe(email)
  })

  it('computes balances and exposes paginated transactions', async () => {
    await login()
    const accounts = await mockRequest('GET', '/accounts')
    expect(accounts.length).toBeGreaterThan(0)
    expect(accounts.every((account) => Number.isInteger(account.balance_cents))).toBe(true)

    const page = await mockRequest('GET', '/transactions?page=1&page_size=5')
    expect(page.items).toHaveLength(5)
    expect(page.total).toBeGreaterThan(5)
    expect(page.items[0]).toHaveProperty('account_name')
  })

  it('creates two linked legs for a transfer and keeps them out of spend', async () => {
    await login()
    const before = await mockRequest('GET', '/transactions?page=1&page_size=100')
    const summaryBefore = await mockRequest('GET', '/reports/summary')
    const accounts = await mockRequest('GET', '/accounts')
    const from = accounts.find((account) => account.type === 'asset')
    const to = accounts.find((account) => account.type === 'asset' && account.id !== from.id)

    const transfer = await mockRequest('POST', '/transfers', {
      from_account_id: from.id,
      to_account_id: to.id,
      amount_cents: 10000,
      occurred_at: `${new Date().toISOString().slice(0, 10)}T10:00:00+08:00`,
    })
    expect(transfer.legs).toHaveLength(2)
    expect(transfer.legs[0].amount_cents + transfer.legs[1].amount_cents).toBe(0)

    const categoryId = transfer.legs[0].category_id
    expect(categoryId).toBeTruthy()
    expect(transfer.legs[1].category_id).toBe(categoryId)
    const categories = await mockRequest('GET', '/categories')
    expect(categories.find((category) => category.id === categoryId)).toMatchObject({
      name: 'Transfer',
      type: 'transfer',
    })

    const after = await mockRequest('GET', '/transactions?page=1&page_size=100')
    expect(after.total).toBe(before.total + 2)

    const summaryAfter = await mockRequest('GET', '/reports/summary')
    expect(summaryAfter.month_expense_cents).toBe(summaryBefore.month_expense_cents)
  })

  it('accrues daily interest on Maribank', async () => {
    await login()
    const accounts = await mockRequest('GET', '/accounts')
    const maribank = accounts.find((account) => account.name === 'Maribank')
    expect(maribank).toMatchObject({
      opening_balance_cents: 1000000,
      interest_rate_bps: 325,
      accrual_frequency: 'daily',
    })

    const interest = (await allTransactions(maribank.id))
      .filter((tx) => tx.description === 'Daily interest')
      .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    expect(interest.length).toBeGreaterThan(0)
    expect(interest[0].amount_cents).toBe(89)
  })

  it('includes accrued interest in the savings balance', async () => {
    await login()
    const maribank = (await mockRequest('GET', '/accounts'))
      .find((account) => account.name === 'Maribank')

    const interestTotal = (await allTransactions(maribank.id))
      .filter((tx) => tx.description === 'Daily interest')
      .reduce((sum, tx) => sum + tx.amount_cents, 0)

    expect(interestTotal).toBeGreaterThan(0)
    expect(maribank.balance_cents).toBe(1000000 + interestTotal)
  })

  it('does not duplicate interest postings when the demo state is reloaded', async () => {
    await login()
    const maribank = (await mockRequest('GET', '/accounts'))
      .find((account) => account.name === 'Maribank')
    const path = `/transactions?account_id=${maribank.id}&page_size=100`
    const before = await mockRequest('GET', path)

    await mockRequest('GET', '/accounts')
    await mockRequest('GET', '/reports/summary')

    const after = await mockRequest('GET', path)
    expect(after.total).toBe(before.total)
  })

  it('persists interest settings on account create and update', async () => {
    await login()
    const created = await mockRequest('POST', '/accounts', {
      name: 'High Yield',
      type: 'asset',
      subtype: 'savings',
      opening_balance_cents: 0,
      interest_rate_bps: 325,
      accrual_frequency: 'daily',
    })
    expect(created).toMatchObject({ interest_rate_bps: 325, accrual_frequency: 'daily' })

    const updated = await mockRequest('PATCH', `/accounts/${created.id}`, {
      interest_rate_bps: 500,
      accrual_frequency: 'monthly',
    })
    expect(updated).toMatchObject({ interest_rate_bps: 500, accrual_frequency: 'monthly' })

    const stored = (await mockRequest('GET', '/accounts')).find(
      (account) => account.id === created.id,
    )
    expect(stored).toMatchObject({ interest_rate_bps: 500, accrual_frequency: 'monthly' })
  })
})

describe('demo debt payments', () => {
  beforeEach(() => {
    resetDemo()
  })

  async function linkedDebt() {
    await login()
    return (await mockRequest('GET', '/debts')).find((debt) => debt.account_id)
  }

  it('posts two transfer legs and reduces the linked debt balance', async () => {
    const debt = await linkedDebt()
    const amount = 10000

    const result = await mockRequest('POST', `/debts/${debt.id}/payments`, {
      amount_cents: amount,
      from_account_id: 1,
      occurred_at: new Date().toISOString().slice(0, 10),
    })

    expect(result.legs).toHaveLength(2)
    expect(result.legs[0].amount_cents).toBe(-amount)
    expect(result.legs[1].amount_cents).toBe(amount)
    expect(result.legs[0].transfer_group_id).toBe(result.legs[1].transfer_group_id)
    expect(result.legs[0].category_id).toBe(result.legs[1].category_id)

    const updated = (await mockRequest('GET', '/debts')).find((item) => item.id === debt.id)
    expect(updated.current_balance_cents).toBe(debt.current_balance_cents - amount)
  })

  it('lists payment legs in the transaction ledger', async () => {
    const debt = await linkedDebt()
    const payment = await mockRequest('POST', `/debts/${debt.id}/payments`, {
      amount_cents: 10000,
      from_account_id: 1,
      occurred_at: new Date().toISOString().slice(0, 10),
    })

    const list = await mockRequest('GET', '/transactions?page_size=100')
    const groupId = payment.legs[0].transfer_group_id
    const legs = list.items.filter((item) => item.transfer_group_id === groupId)

    expect(legs).toHaveLength(2)
    expect(legs.map((leg) => leg.amount_cents).sort()).toEqual([-10000, 10000])
    expect(legs.every((leg) => leg.category_name === 'Debt payment')).toBe(true)
    expect(legs.every((leg) => leg.is_debt_payment === true)).toBe(true)
  })

  it('rejects overpayment, a non-asset source, and a non-positive amount', async () => {
    const debt = await linkedDebt()
    const path = `/debts/${debt.id}/payments`

    await expect(mockRequest('POST', path, {
      amount_cents: debt.current_balance_cents + 1,
      from_account_id: 1,
    })).rejects.toMatchObject({ status: 400, fields: expect.objectContaining({ amount_cents: expect.any(String) }) })

    await expect(mockRequest('POST', path, {
      amount_cents: 100,
      from_account_id: 3,
    })).rejects.toMatchObject({ status: 400 })

    await expect(mockRequest('POST', path, {
      amount_cents: 0,
      from_account_id: 1,
    })).rejects.toMatchObject({ status: 400 })
  })

  it('blocks deleting a debt while it has an active payment', async () => {
    const debt = await linkedDebt()
    const payment = await mockRequest('POST', `/debts/${debt.id}/payments`, {
      amount_cents: 10000,
      from_account_id: 1,
    })

    await expect(mockRequest('DELETE', `/debts/${debt.id}`)).rejects.toMatchObject({
      status: 409,
      code: 'debt_in_use',
    })

    await mockRequest('DELETE', `/transactions/${payment.legs[0].id}`)
    expect(await mockRequest('DELETE', `/debts/${debt.id}`)).toBeNull()
  })

  it('restores the debt and removes both legs when a payment leg is deleted', async () => {
    const debt = await linkedDebt()
    const payment = await mockRequest('POST', `/debts/${debt.id}/payments`, {
      amount_cents: 10000,
      from_account_id: 1,
    })

    await mockRequest('DELETE', `/transactions/${payment.legs[0].id}`)

    const restored = (await mockRequest('GET', '/debts')).find((item) => item.id === debt.id)
    expect(restored.current_balance_cents).toBe(debt.current_balance_cents)
    await expect(mockRequest('DELETE', `/transactions/${payment.legs[0].id}`)).rejects.toMatchObject({
      status: 404,
    })
  })
})
