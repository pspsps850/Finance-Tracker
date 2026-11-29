import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api } from '../api.js'
import { ToastProvider } from '../components/Toast.jsx'
import { todayKey } from '../lib/dates.js'
import { Debts } from './Debts.jsx'

const debts = [
  {
    id: 1,
    name: 'Car loan',
    account_id: null,
    principal_cents: 90000000,
    current_balance_cents: 64000000,
    interest_rate_bps: 650,
    minimum_payment_cents: 1500000,
    due_day: 10,
  },
  {
    id: 2,
    name: 'Credit card balance',
    account_id: 2,
    principal_cents: 5000000,
    current_balance_cents: 2500000,
    interest_rate_bps: 0,
    minimum_payment_cents: 50000,
    due_day: 5,
  },
]

const accounts = [
  { id: 1, name: 'BPI Savings', type: 'asset', is_active: 1 },
  { id: 2, name: 'BPI Credit Card', type: 'liability', is_active: 1 },
  { id: 3, name: 'Old store card', type: 'liability', is_active: 0 },
  { id: 4, name: 'Archived savings', type: 'asset', is_active: 0 },
]

function renderDebts(accountRows = accounts) {
  vi.spyOn(api.debts, 'list').mockResolvedValue(debts)
  vi.spyOn(api.accounts, 'list').mockResolvedValue(accountRows)
  render(
    <ToastProvider>
      <Debts />
    </ToastProvider>,
  )
}

describe('debt editor linked accounts', () => {
  afterEach(() => vi.restoreAllMocks())

  it('offers only active liability accounts in the linked-account selector', async () => {
    const user = userEvent.setup()
    renderDebts()

    await screen.findByText('Car loan')
    await user.click(screen.getByRole('button', { name: 'New debt' }))

    const select = await screen.findByLabelText('Linked account')
    expect(Array.from(select.options, (option) => option.textContent)).toEqual([
      'No account',
      'BPI Credit Card',
    ])
    expect(within(select).queryByRole('option', { name: 'BPI Savings' })).toBeNull()
    expect(within(select).queryByRole('option', { name: 'Old store card' })).toBeNull()
  })
})

describe('debt payments', () => {
  afterEach(() => vi.restoreAllMocks())

  it('posts the parsed amount, source account and date for a linked debt', async () => {
    const user = userEvent.setup()
    renderDebts()
    const paySpy = vi.spyOn(api.debts, 'pay').mockResolvedValue({ debt: {}, legs: [] })
    const row = (await screen.findByText('Credit card balance')).closest('tr')

    await user.click(within(row).getByRole('button', { name: 'Pay' }))
    await user.type(await screen.findByLabelText('Amount'), '250.00')
    await user.selectOptions(screen.getByLabelText('Pay from'), '1')
    await user.click(screen.getByRole('button', { name: 'Record payment' }))

    expect(paySpy).toHaveBeenCalledWith(2, expect.objectContaining({
      amount_cents: 25000,
      from_account_id: 1,
      occurred_at: todayKey(),
    }))
    expect(await screen.findByText('Payment recorded.')).toBeTruthy()
  })

  it('offers only active asset accounts in the Pay from selector', async () => {
    const user = userEvent.setup()
    renderDebts()
    const row = (await screen.findByText('Credit card balance')).closest('tr')

    await user.click(within(row).getByRole('button', { name: 'Pay' }))
    const select = await screen.findByLabelText('Pay from')
    expect(Array.from(select.options, (option) => option.textContent)).toEqual([
      'Choose an account',
      'BPI Savings',
    ])
    expect(within(select).queryByRole('option', { name: 'Archived savings' })).toBeNull()
    expect(within(select).queryByRole('option', { name: 'BPI Credit Card' })).toBeNull()
  })

  it('disables Pay when no active asset account exists', async () => {
    renderDebts(accounts.filter((account) => account.type !== 'asset' || !account.is_active))
    const row = (await screen.findByText('Credit card balance')).closest('tr')

    expect(within(row).getByRole('button', { name: 'Pay' }).disabled).toBe(true)
    expect(within(row).queryByRole('button', { name: 'Pay' }).title).toBe(
      'No active asset account available',
    )
  })
})
