import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api } from '../api.js'
import { ToastProvider } from '../components/Toast.jsx'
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
]

const accounts = [
  { id: 1, name: 'BPI Savings', type: 'asset', is_active: 1 },
  { id: 2, name: 'BPI Credit Card', type: 'liability', is_active: 1 },
  { id: 3, name: 'Old store card', type: 'liability', is_active: 0 },
]

function renderDebts() {
  vi.spyOn(api.debts, 'list').mockResolvedValue(debts)
  vi.spyOn(api.accounts, 'list').mockResolvedValue(accounts)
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
