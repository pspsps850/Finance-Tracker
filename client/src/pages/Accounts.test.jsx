import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api } from '../api.js'
import { ToastProvider } from '../components/Toast.jsx'
import { Accounts } from './Accounts.jsx'

const accounts = [
  {
    id: 1,
    name: 'Maribank Savings',
    type: 'asset',
    subtype: 'savings',
    currency: 'PHP',
    is_active: 1,
    opening_balance_cents: 1000000,
    balance_cents: 1000000,
    interest_rate_bps: 325,
    accrual_frequency: 'daily',
  },
  {
    id: 2,
    name: 'Credit Card',
    type: 'liability',
    subtype: 'credit_card',
    currency: 'PHP',
    is_active: 1,
    opening_balance_cents: 1250000,
    balance_cents: 1250000,
    limit_cents: 5000000,
    interest_rate_bps: 0,
    accrual_frequency: 'daily',
  },
]

function renderAccounts() {
  vi.spyOn(api.accounts, 'list').mockResolvedValue(accounts)
  const createSpy = vi.spyOn(api.accounts, 'create').mockResolvedValue({ id: 3 })
  const updateSpy = vi.spyOn(api.accounts, 'update').mockResolvedValue({ id: 1 })
  render(
    <ToastProvider>
      <Accounts />
    </ToastProvider>,
  )
  return { createSpy, updateSpy }
}

async function openEditor(user, name) {
  const card = await screen.findByText(name)
  await user.click(within(card.closest('article')).getByRole('button', { name: 'Edit' }))
}

describe('account interest settings', () => {
  afterEach(() => vi.restoreAllMocks())

  it('prefills interest fields for an asset account', async () => {
    const user = userEvent.setup()
    renderAccounts()
    await openEditor(user, 'Maribank Savings')

    expect((await screen.findByLabelText('Interest rate %')).value).toBe('3.25')
    expect(screen.getByLabelText('Accrual frequency').value).toBe('daily')
  })

  it('sends a percentage rate as basis points for a new asset', async () => {
    const user = userEvent.setup()
    const { createSpy } = renderAccounts()
    await screen.findByText('Maribank Savings')
    await user.click(screen.getByRole('button', { name: 'New account' }))

    await user.type(await screen.findByLabelText('Name'), 'Time deposit')
    await user.type(screen.getByLabelText('Interest rate %'), '3.25')
    await user.selectOptions(screen.getByLabelText('Accrual frequency'), 'monthly')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Time deposit',
        interest_rate_bps: 325,
        accrual_frequency: 'monthly',
      }),
    )
  })

  it('hides interest fields and omits interest keys for a liability', async () => {
    const user = userEvent.setup()
    const { updateSpy } = renderAccounts()
    await openEditor(user, 'Credit Card')

    expect(await screen.findByRole('heading', { name: 'Edit account' })).toBeTruthy()
    expect(screen.queryByLabelText('Interest rate %')).toBeNull()
    expect(screen.queryByLabelText('Accrual frequency')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    const payload = updateSpy.mock.calls[0][1]
    expect(payload).not.toHaveProperty('interest_rate_bps')
    expect(payload).not.toHaveProperty('accrual_frequency')
  })
})

describe('account credit limits', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows total and remaining limit on a liability card', async () => {
    renderAccounts()
    const card = (await screen.findByText('Credit Card')).closest('article')

    expect(within(card).getByText('Total limit')).toBeTruthy()
    expect(within(card).getByText('₱50,000.00')).toBeTruthy()
    expect(within(card).getByText('Remaining limit')).toBeTruthy()
    expect(within(card).getByText('₱37,500.00')).toBeTruthy()
    expect(within(card).queryByText('Outstanding')).toBeNull()
    expect(within(card).queryByText('Balance')).toBeNull()
  })

  it('prefills and submits the credit limit when editing a liability', async () => {
    const user = userEvent.setup()
    const { updateSpy } = renderAccounts()
    await openEditor(user, 'Credit Card')

    const limit = await screen.findByLabelText('Credit limit')
    expect(limit.value).toBe('50000.00')
    await user.clear(limit)
    await user.type(limit, '60000')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(updateSpy).toHaveBeenCalledWith(2, expect.objectContaining({ limit_cents: 6000000 }))
  })

  it('sends a null limit when the credit limit is left blank', async () => {
    const user = userEvent.setup()
    const { updateSpy } = renderAccounts()
    await openEditor(user, 'Credit Card')

    await user.clear(await screen.findByLabelText('Credit limit'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(updateSpy).toHaveBeenCalledWith(2, expect.objectContaining({ limit_cents: null }))
  })

  it('omits the credit limit when creating an asset', async () => {
    const user = userEvent.setup()
    const { createSpy } = renderAccounts()
    await screen.findByText('Maribank Savings')
    await user.click(screen.getByRole('button', { name: 'New account' }))

    expect(screen.queryByLabelText('Credit limit')).toBeNull()
    await user.type(await screen.findByLabelText('Name'), 'Emergency fund')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(createSpy).toHaveBeenCalledTimes(1)
    expect(createSpy.mock.calls[0][0]).not.toHaveProperty('limit_cents')
  })
})
