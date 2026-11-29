import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { api } from './api.js'
import { App } from './App.jsx'

function renderSignedIn(path) {
  localStorage.setItem('ft_mock_session', '1')
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const pages = [
  ['/', 'Net position'],
  ['/transactions', 'Transactions'],
  ['/accounts', 'Accounts'],
  ['/categories', 'Categories'],
  ['/budgets', 'Budgets'],
  ['/goals', 'Goals'],
  ['/debts', 'Debts'],
  ['/subscriptions', 'Subscriptions'],
]

describe('signed-in routes', () => {
  it('toggles dark mode from the sidebar', async () => {
    const user = userEvent.setup()
    renderSignedIn('/')

    await user.click(await screen.findByRole('button', { name: 'Switch to dark mode' }))

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('ft_theme')).toBe('dark')
  })

  it.each(pages)('renders %s without crashing', async (path, heading) => {
    renderSignedIn(path)
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy()
  })

  it('renders goal cards with formatted target amounts', async () => {
    renderSignedIn('/goals')

    expect(await screen.findByRole('heading', { level: 1, name: 'Goals' })).toBeTruthy()
    expect(await screen.findByText('Emergency fund')).toBeTruthy()
    expect(await screen.findByText(/of ₱150,000/)).toBeTruthy()
  })

  it('renders subscriptions without leaking debt records', async () => {
    renderSignedIn('/subscriptions')

    expect(await screen.findByText('Netflix')).toBeTruthy()
    expect(screen.queryByText('Car loan')).toBeNull()
    expect(screen.queryByText(/No route for GET \/api\/debts/)).toBeNull()
  })

  it('saves a subscription with the selected billing cycle', async () => {
    const user = userEvent.setup()
    renderSignedIn('/subscriptions')

    await screen.findByText('Netflix')
    await user.click(screen.getByRole('button', { name: 'New subscription' }))

    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Disney Plus')
    await user.type(within(dialog).getByLabelText('Amount'), '1499.00')
    await user.selectOptions(within(dialog).getByLabelText('Billing cycle'), 'yearly')
    await user.click(within(dialog).getByRole('button', { name: 'Track subscription' }))

    expect(await screen.findByText('Subscription added.')).toBeTruthy()
    expect(await screen.findByText('Disney Plus')).toBeTruthy()
    expect(screen.queryByText('Choose a billing cycle.')).toBeNull()
  })

  it('offers only the allowed types in the category picker', async () => {
    const user = userEvent.setup()
    renderSignedIn('/categories')

    await user.click(await screen.findByRole('button', { name: 'New category' }))

    const dialog = await screen.findByRole('dialog')
    const typeSelect = within(dialog).getByLabelText('Type')
    expect(Array.from(typeSelect.options, (option) => option.value)).toEqual([
      'needs',
      'wants',
      'income',
      'utilities',
      'maintenance',
      'others',
    ])
  })

  it('keeps a legacy savings type selected but disabled when editing', async () => {
    const user = userEvent.setup()
    renderSignedIn('/categories')

    await user.click(await screen.findByRole('button', { name: 'Edit Emergency fund' }))

    const dialog = await screen.findByRole('dialog')
    const typeSelect = within(dialog).getByLabelText('Type')
    expect(typeSelect.value).toBe('savings')
    expect(within(typeSelect).getByRole('option', { name: 'Savings' }).disabled).toBe(true)
    expect(within(typeSelect).getByRole('option', { name: 'Needs' }).disabled).toBe(false)
  })

  it('keeps a legacy transfer type selected but disabled when editing', async () => {
    localStorage.setItem('ft_mock_session', '1')
    await api.categories.update(1, { type: 'transfer' })

    const user = userEvent.setup()
    renderSignedIn('/categories')

    await user.click(await screen.findByRole('button', { name: 'Edit Rent' }))

    const dialog = await screen.findByRole('dialog')
    const typeSelect = within(dialog).getByLabelText('Type')
    expect(typeSelect.value).toBe('transfer')
    expect(within(typeSelect).getByRole('option', { name: 'Transfer' }).disabled).toBe(true)
    expect(within(typeSelect).getByRole('option', { name: 'Utilities' }).disabled).toBe(false)
  })

  it('creates a category with a newly offered type', async () => {
    const user = userEvent.setup()
    renderSignedIn('/categories')

    await user.click(await screen.findByRole('button', { name: 'New category' }))

    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Home repairs')
    await user.selectOptions(within(dialog).getByLabelText('Type'), 'maintenance')
    await user.click(within(dialog).getByRole('button', { name: 'Create category' }))

    expect(await screen.findByText('Category created.')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Maintenance' })).toBeTruthy()
  })

  it('records a transaction through the composer and refreshes the ledger', async () => {
    const user = userEvent.setup()
    renderSignedIn('/transactions')

    await screen.findByRole('heading', { level: 1, name: 'Transactions' })
    await user.click(screen.getByRole('button', { name: 'New entry' }))

    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('Account'), '1')
    await user.selectOptions(within(dialog).getByLabelText('Category'), '2')
    await user.type(within(dialog).getByLabelText('Amount'), '250.00')
    await user.type(within(dialog).getByLabelText('Description'), 'Coffee with the team')
    await user.click(within(dialog).getByRole('button', { name: 'Record entry' }))

    expect(await screen.findByText('Entry recorded.')).toBeTruthy()
    expect(await screen.findByText('Coffee with the team')).toBeTruthy()
  })
})
